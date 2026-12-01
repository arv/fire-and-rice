/**
 * The campaign's missions: each map loads and passes the editor's checks,
 * each opens as its recipe says, and each can be won with the rules as they
 * are, by a stand-in that gives only orders a player could
 * (ai/missionPlayer.ts). `node tools/campaign/play.ts` shows the same runs
 * with their times.
 */
import {describe, expect, it} from 'vitest';
import {analyse} from '../editor/analysis.ts';
import {playMission} from './ai/missionPlayer.ts';
import {AiSeats} from './aiSeats.ts';
import {createWorld, createWorldAsync} from './create.ts';
import {checkInvariants} from './debug/invariants.ts';
import {buildingDef} from './defs/buildings.ts';
import {START_STOCK} from './defs/economy.ts';
import {
  MISSION_DEFS,
  parseMissionId,
  type MissionDef,
} from './defs/missions.ts';
import {minutes} from './defs/time.ts';
import {hashWorld} from './hash.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as Event from './ids/eventKindEnum.ts';
import * as Match from './ids/matchStateEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import {NO_ID} from './ids/types.ts';
import {parseMapData} from './mapFile.ts';
import {deserializeWorld, serializeWorld} from './save.ts';
import {run} from './testUtils.ts';
import {tickWorld} from './tick.ts';
import type {World} from './world.ts';

/** Whole matches: the slowest takes some seconds, more on a busy machine. */
const LONG = 300_000;

function boot(def: MissionDef): Promise<World> {
  return createWorldAsync({
    seed: def.seed,
    players: def.players.map(p => ({...p})),
    mission: MISSION_DEFS.indexOf(def),
    ...(def.conquestOnly ? {conquestOnly: true} : {}),
  });
}

const cases = MISSION_DEFS.map(def => [def.key, def] as const);

describe('the campaign', () => {
  it('has five missions with keys of their own, found by key', () => {
    expect(MISSION_DEFS.map(d => d.key)).toEqual([
      'valley',
      'lean',
      'iron',
      'harvest',
      'road',
    ]);
    MISSION_DEFS.forEach((def, id) => {
      expect(parseMissionId(def.key)).toBe(id);
      expect(def.objectives.length).toBeGreaterThan(0);
    });
  });

  it('refuses to open a mission without its map', () => {
    expect(() =>
      createWorld({seed: 1, players: [{kind: PlayerKind.human}], mission: 0}),
    ).toThrow(/createWorldAsync/);
  });
});

describe.each(cases)('mission %s', (_, def) => {
  it('has a map that passes the editor’s checks, seat for seat', async () => {
    const map = parseMapData(await def.loadMap());
    expect(map.players).toBe(def.players.length);
    const report = analyse(map);
    expect(report.checks.filter(c => c.level === 'error')).toEqual([]);
    // Short of nothing a town needs within walking distance.
    for (const metric of report.metrics) {
      expect(Math.min(...metric.values), metric.name).toBeGreaterThanOrEqual(
        metric.least,
      );
    }
  });

  it('opens with its buildings standing and manned', async () => {
    const world = await boot(def);
    const own = () => [...world.buildings.values()].filter(b => b.owner === 0);
    expect(own()).toHaveLength(1 + (def.setup?.buildings?.length ?? 0));
    const hq = own().find(b => b.type === BuildingTypeId.headquarters)!;
    expect(hq.stock).toEqual(def.setup?.stock ?? START_STOCK);
    run(world, minutes(2));
    expect(checkInvariants(world).violations).toEqual([]);
    const unmanned = own().filter(
      b => buildingDef(b.type).workers > 0 && b.workerId === NO_ID,
    );
    expect(unmanned.map(b => buildingDef(b.type).name)).toEqual([]);
    // Nothing is won by standing still.
    expect(world.outcome.state).toBe(Match.playing);
    expect(world.objectivesDone).not.toContain(true);
  });

  it(
    'can be won with the rules as they are',
    async () => {
      const mission = await playMission(MISSION_DEFS.indexOf(def));
      const {world} = mission;
      while (world.outcome.state !== Match.over && world.tick < minutes(90)) {
        mission.step();
      }
      expect(world.objectivesDone).toEqual(def.objectives.map(() => true));
      expect(world.outcome).toMatchObject({state: Match.over, winner: 0});
      expect(checkInvariants(world).violations).toEqual([]);
    },
    LONG,
  );
});

describe('a mission through a save', () => {
  it('keeps its mission and what is met, and goes on as before', async () => {
    const mission = await playMission(0);
    const {world} = mission;
    // Past the buildings, short of the charcoal.
    while (world.tick < minutes(2)) mission.step();
    expect(world.objectivesDone).toContain(true);
    expect(world.objectivesDone).toContain(false);
    const loaded = deserializeWorld(serializeWorld(world));
    expect(loaded.missionId).toBe(0);
    expect(loaded.objectivesDone).toEqual(world.objectivesDone);
    run(world, minutes(1));
    run(loaded, minutes(1));
    expect(hashWorld(loaded)).toBe(hashWorld(world));
  });
});

describe('the rival of a mission', () => {
  it.each(['harvest', 'road'])(
    'builds its town on %s and beats a player who does nothing',
    async key => {
      const world = await boot(MISSION_DEFS[parseMissionId(key)!]!);
      const rivals = new AiSeats(world);
      let castleAt = 0;
      let fell = false;
      while (world.outcome.state !== Match.over && world.tick < minutes(75)) {
        tickWorld(world, rivals.decide(world));
        castleAt ||= [...world.buildings.values()].some(
          b => b.owner === 1 && b.type === BuildingTypeId.castle,
        )
          ? world.tick
          : 0;
        fell ||= world.pendingEvents.some(
          e => e.kind === Event.playerDefeated && e.loser === 0,
        );
        world.pendingEvents.length = 0;
        world.pendingDeltas.length = 0;
      }
      expect(castleAt).toBeGreaterThan(0);
      expect(fell).toBe(true);
      expect(world.outcome.winner).toBe(1);
    },
    LONG,
  );
});
