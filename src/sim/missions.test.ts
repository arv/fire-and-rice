/**
 * The lessons (the story's chapters are in story.test.ts): each map loads and passes the editor's checks,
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
import {BUILDING_DEFS, buildingDef} from './defs/buildings.ts';
import {START_STOCK} from './defs/economy.ts';
import {
  LESSON_DEFS,
  missionAllows,
  missionAllowsPolicies,
  parseMissionId,
  type MissionDef,
} from './defs/missions.ts';
import {minutes} from './defs/time.ts';
import {placementProblem} from './footprint.ts';
import {hashWorld} from './hash.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as BuildMenuTab from './ids/buildMenuTabEnum.ts';
import * as K from './ids/commandKindEnum.ts';
import * as Event from './ids/eventKindEnum.ts';
import * as Match from './ids/matchStateEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as PolicyId from './ids/policyIdEnum.ts';
import {NO_ID, type BuildingTypeId as TypeId} from './ids/types.ts';
import * as U from './ids/upgradeIdEnum.ts';
import {parseMapData} from './mapFile.ts';
import {deserializeWorld, serializeWorld} from './save.ts';
import {seesSite} from './systems/sight.ts';
import {run} from './testUtils.ts';
import {tickWorld} from './tick.ts';
import type {Building, World} from './world.ts';

/** Whole matches: the slowest takes some seconds, more on a busy machine. */
const LONG = 300_000;

function boot(def: MissionDef): Promise<World> {
  return createWorldAsync({
    seed: def.seed,
    players: def.players.map(p => ({...p})),
    mission: LESSON_DEFS.indexOf(def),
    ...(def.conquestOnly ? {conquestOnly: true} : {}),
  });
}

const cases = LESSON_DEFS.map(def => [def.key, def] as const);

describe('the lessons', () => {
  it('has six missions with keys of their own, found by key', () => {
    expect(LESSON_DEFS.map(d => d.key)).toEqual([
      'valley',
      'lean',
      'iron',
      'harvest',
      'province',
      'road',
    ]);
    LESSON_DEFS.forEach((def, id) => {
      expect(parseMissionId(def.key)).toBe(id);
      expect(def.objectives.length).toBeGreaterThan(0);
    });
  });

  it('allows more with each mission, and the whole game in the last', () => {
    LESSON_DEFS.forEach((def, id) => {
      expect(new Set(def.allows).size, def.key).toBe(def.allows.length);
      for (const type of LESSON_DEFS[id - 1]?.allows ?? []) {
        expect(def.allows, def.key).toContain(type);
      }
    });
    expect([...LESSON_DEFS.at(-1)!.allows].sort((a, z) => a - z)).toEqual(
      BUILDING_DEFS.filter(d => d.buildable).map(d => d.id),
    );
  });

  it('allows what each mission opens with and asks for', () => {
    for (const def of LESSON_DEFS) {
      const needed = [
        ...(def.setup?.buildings ?? []).map(b => b.type),
        ...def.objectives.flatMap(({goal}) =>
          goal.kind === 'buildings' ? [goal.building] : [],
        ),
      ];
      for (const type of needed) expect(def.allows, def.key).toContain(type);
      // The menu opens on this tab.
      expect(
        def.allows.some(t => buildingDef(t).tab === BuildMenuTab.materials),
      ).toBe(true);
    }
  });

  it('has policies from the mission that teaches them on', () => {
    expect(LESSON_DEFS.map((_, id) => missionAllowsPolicies(id))).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    for (const def of LESSON_DEFS) {
      if (def.objectives.some(o => o.goal.kind === 'policies')) {
        expect(def.policies, def.key).toBe(true);
      }
    }
    expect(missionAllowsPolicies(NO_ID)).toBe(true);
  });

  it('limits no match that is not a mission', () => {
    for (const {id} of BUILDING_DEFS) {
      expect(missionAllows(NO_ID, id)).toBe(true);
    }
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
      const mission = await playMission(LESSON_DEFS.indexOf(def));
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

/** Order a building at the first spot near home that the ground allows,
 * and say whether it went up. */
function order(world: World, building: TypeId): boolean {
  const home = world.starts[0]!;
  const view = {map: world.map, buildings: [...world.buildings.values()]};
  for (let dy = -12; dy <= 12; dy++) {
    for (let dx = -12; dx <= 12; dx++) {
      const x = home.x + dx;
      const y = home.y + dy;
      if (placementProblem(view, 0, building, x, y)) continue;
      // A person builds where it can see (systems/sight.ts).
      if (!seesSite(world, 0, building, x, y, 0)) continue;
      const before = world.buildings.size;
      tickWorld(world, [
        {playerId: 0, cmd: {kind: K.build, building, x, y, facing: 0}},
      ]);
      return world.buildings.size > before;
    }
  }
  throw new Error(`nowhere to put ${buildingDef(building).key}`);
}

describe('what a mission does not allow', () => {
  it('cannot be placed', async () => {
    const world = await boot(LESSON_DEFS[0]!);
    expect(order(world, BuildingTypeId.watchtower)).toBe(false);
    expect(order(world, BuildingTypeId.shrine)).toBe(false);
    expect(order(world, BuildingTypeId.woodcutter)).toBe(true);
  });

  it('can be placed in a match that is no mission', () => {
    const world = createWorld(1);
    expect(order(world, BuildingTypeId.watchtower)).toBe(true);
    expect(order(world, BuildingTypeId.shrine)).toBe(true);
  });

  it.each([
    ['iron', false],
    ['road', true],
  ] as const)('cannot be upgraded into on %s: %s', async (key, allowed) => {
    const world = await boot(LESSON_DEFS[parseMissionId(key)!]!);
    const fort: Building = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === BuildingTypeId.fort,
    )!;
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {kind: K.upgrade, buildingId: fort.id, upgrade: U.castle},
      },
    ]);
    expect(fort.upgrade).toBe(allowed ? U.castle : 0);
  });
});

describe.each([
  ['iron', false],
  ['road', true],
] as const)('the policies on %s: %s', (key, open) => {
  it('are offered and can be chosen only where the mission has them', async () => {
    const world = await boot(LESSON_DEFS[parseMissionId(key)!]!);
    // Its fort stands already, so the first tick opens tier II.
    tickWorld(world, []);
    expect(
      world.pendingEvents.some(e => e.kind === Event.policyAvailable),
    ).toBe(open);
    tickWorld(world, [
      {playerId: 0, cmd: {kind: K.choosePolicy, policy: PolicyId.guilds}},
    ]);
    expect(world.players[0]!.economyPolicy).toBe(open ? PolicyId.guilds : 0);
  });
});

describe('the house laws', () => {
  // The stand-in takes guilds and warrior-farmers. These cost more rice.
  it(
    'can be won with free markets and a warrior class too',
    async () => {
      const mission = await playMission(parseMissionId('province')!);
      const {world} = mission;
      // Its fort stands already, so the first tick opens tier II.
      tickWorld(world, []);
      tickWorld(
        world,
        [PolicyId.freeMarkets, PolicyId.warriorClass].map(policy => ({
          playerId: 0,
          cmd: {kind: K.choosePolicy, policy},
        })),
      );
      while (world.outcome.state !== Match.over && world.tick < minutes(30)) {
        mission.step();
      }
      expect(world.players[0]).toMatchObject({
        economyPolicy: PolicyId.freeMarkets,
        warriorPolicy: PolicyId.warriorClass,
      });
      expect(world.outcome).toMatchObject({state: Match.over, winner: 0});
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
  it.each([
    ['harvest', false],
    ['road', true],
  ] as const)(
    'builds only what %s allows and beats a player who does nothing',
    async (key, raisesCastle) => {
      const world = await boot(LESSON_DEFS[parseMissionId(key)!]!);
      const rivals = new AiSeats(world);
      let castleAt = 0;
      let fell = false;
      const built = new Set<TypeId>();
      while (world.outcome.state !== Match.over && world.tick < minutes(75)) {
        tickWorld(world, rivals.decide(world));
        castleAt ||= [...world.buildings.values()].some(
          b => b.owner === 1 && b.type === BuildingTypeId.castle,
        )
          ? world.tick
          : 0;
        for (const b of world.buildings.values()) {
          if (b.owner === 1) built.add(b.type);
        }
        fell ||= world.pendingEvents.some(
          e => e.kind === Event.playerDefeated && e.loser === 0,
        );
        world.pendingEvents.length = 0;
        world.pendingDeltas.length = 0;
      }
      expect(castleAt > 0).toBe(raisesCastle);
      built.delete(BuildingTypeId.headquarters);
      const {allows} = LESSON_DEFS[world.missionId]!;
      expect([...built].filter(t => !allows.includes(t))).toEqual([]);
      expect(fell).toBe(true);
      expect(world.outcome.winner).toBe(1);
    },
    LONG,
  );
});
