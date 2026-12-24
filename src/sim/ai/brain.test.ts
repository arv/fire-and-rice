/**
 * The computer player in whole matches, kept short. The long runs over many
 * seeds are tools/ai/evaluate.ts.
 */
import {describe, expect, it} from 'vitest';
import {sanitizeCommand} from '../commands.ts';
import {createWorld} from '../create.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {AI_BEAT_TICKS, aiProfile, type AiPlanStep} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {goodCount} from '../defs/goods.ts';
import {minutes} from '../defs/time.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {tickWorld, type PlayerCommand} from '../tick.ts';
import {spawnUnit, type World} from '../world.ts';
import {computerBrain} from './brain.ts';
import {createMatch, type AiMatch} from './match.ts';
import {rockWithin} from './sites.ts';

function built(world: World, seat: number, type: BuildingTypeId): number {
  return [...world.buildings.values()].filter(
    b => b.owner === seat && !b.dead && b.type === type,
  ).length;
}

/** Play on, keeping every order given. */
function play(match: AiMatch, ticks: number): PlayerCommand[] {
  const log: PlayerCommand[] = [];
  for (let t = 0; t < ticks; t++) log.push(...match.step());
  return log;
}

describe('the computer player', () => {
  it('stands up a village, reaps a harvest and reaches tier II', () => {
    const match = createMatch({seed: 7, seats: 2});
    const log = play(match, minutes(13));

    for (const seat of [0, 1]) {
      const {world} = match;
      expect(built(world, seat, B.woodcutter)).toBeGreaterThanOrEqual(3);
      expect(built(world, seat, B.ricePaddy)).toBeGreaterThanOrEqual(3);
      expect(built(world, seat, B.fishery)).toBeGreaterThanOrEqual(1);
      expect(built(world, seat, B.quarry)).toBeGreaterThanOrEqual(1);
      const {milestones, lost} = match.seats[seat]!;
      // Paddies planted in the first spring.
      expect(milestones.firstHarvest).toBeLessThan(minutes(9));
      expect(milestones.firstRecruit).toBeLessThan(minutes(1));
      expect(milestones.tierII).toBeLessThan(minutes(15));
      expect(lost).toBeLessThanOrEqual(0);
    }
    expect(checkInvariants(match.world).violations).toEqual([]);

    // By the players' rules: orders a player can give, and no cheats.
    expect(log.length).toBeGreaterThan(50);
    expect(match.world.admin).toEqual({enabled: false, instantBuild: false});
    for (const {cmd} of log) {
      expect(cmd.kind).not.toBe(K.admin);
      expect(sanitizeCommand(cmd)).toEqual(cmd);
    }
  });

  it('gives the same orders in the same match', () => {
    const one = createMatch({seed: 42, seats: 3});
    const two = createMatch({seed: 42, seats: 3});
    expect(play(one, minutes(4))).toEqual(play(two, minutes(4)));
    expect(hashWorld(one.world)).toBe(hashWorld(two.world));
  });

  it('is not needed to play its orders back', () => {
    const match = createMatch({seed: 7, seats: 2});
    const ticks = minutes(12);
    const log = Array.from({length: ticks}, () => match.step());
    // As a replay does: the same world from the same recipe, the orders at
    // their ticks, and no brain to fill the caches the brain looked into.
    const replayed = createWorld({
      seed: 7,
      players: [{kind: PlayerKind.ai}, {kind: PlayerKind.ai}],
      adminEnabled: false,
    });
    for (const commands of log) tickWorld(replayed, commands);
    expect(hashWorld(replayed)).toBe(hashWorld(match.world));
  });

  it('only reads the world it thinks about', () => {
    const match = createMatch({seed: 1, seats: 2});
    match.run(minutes(5));
    const brains = match.world.players.map(p => computerBrain(p));
    for (let i = 0; i < AI_BEAT_TICKS * 4; i++) {
      const before = hashWorld(match.world);
      for (const brain of brains) brain.decide(match.world);
      expect(hashWorld(match.world)).toBe(before);
      tickWorld(match.world, []);
    }
  });

  it('is told nothing of what its seat cannot see', () => {
    const match = createMatch({seed: 7, seats: 2});
    match.run(minutes(13));
    const saved = serializeWorld(match.world);

    /** Seat 0's orders from a new brain, the world standing still. */
    const ordersIn = (world: World): unknown[] => {
      const brain = computerBrain(world.players[0]!);
      const from = world.tick;
      return Array.from({length: AI_BEAT_TICKS * 4}, (_, i) => {
        world.tick = from + i;
        return brain.decide(world);
      });
    };

    const changed = deserializeWorld(saved);
    const theirs = [...changed.buildings.values()].filter(b => b.owner === 1);
    for (const b of theirs) {
      b.stock = {[Good.spear]: 99, [Good.rice]: 999};
      b.inputs = {};
      b.paused = true;
      if (b.type === B.headquarters) b.training = [U.ashigaru, U.ashigaru];
    }
    changed.players[1]!.priceCut = {[Good.rice]: 0.5};
    changed.players[1]!.smithy = [{good: Good.armour, keep: 9}];
    // An army at their own headquarters, far from anything of seat 0's.
    const home = footprintCentre(
      footprintOf(theirs.find(b => b.type === B.headquarters)!),
    );
    for (let i = 0; i < 30; i++) {
      spawnUnit(changed, U.ashigaru, 1, home.x - 3 + (i % 6), home.y + 4);
    }

    expect(ordersIn(changed)).toEqual(ordersIn(deserializeWorld(saved)));
  });

  it('takes the town over after a restart, with no memory', () => {
    const match = createMatch({seed: 7, seats: 2});
    match.run(minutes(7) + 7);
    for (let i = 0; i < 3; i++) {
      match.restore();
      match.run(minutes(2));
    }
    for (const seat of [0, 1]) {
      // The iron line goes up across the restarts, and nothing is thrown
      // away on the way.
      expect(built(match.world, seat, B.ironSandPit)).toBe(1);
      expect(built(match.world, seat, B.tatara)).toBe(1);
      expect(built(match.world, seat, B.smithy)).toBe(1);
      // One seat's forward watchtower may fall in the skirmish at minute 12.
      expect(match.seats[seat]!.lost).toBeLessThanOrEqual(1);
    }
    expect(checkInvariants(match.world).violations).toEqual([]);
  });

  // The plan always has a use for materials: unsaved, a castle that fell behind
  // came ten minutes late or never.
  it('saves for its castle once it is time for one', () => {
    const match = createMatch({seed: 7, seats: 1});
    match.run(minutes(11));
    const saved = serializeWorld(match.world);

    /** What it starts over four beats with too little stone for a castle, the
     * world standing still. */
    const startsAt = (tick: number): BuildingTypeId[] => {
      const world = deserializeWorld(saved);
      for (const b of world.buildings.values()) {
        b.stock[Good.log] = b.type === B.headquarters ? 20 : 0;
        b.stock[Good.stone] = b.type === B.headquarters ? 2 : 0;
      }
      const brain = computerBrain(world.players[0]!);
      const out: BuildingTypeId[] = [];
      for (let i = 0; i < AI_BEAT_TICKS * 4; i++) {
        world.tick = tick + i;
        for (const cmd of brain.decide(world)) {
          if (cmd.kind === K.build) out.push(cmd.building);
        }
      }
      return out;
    };

    const ofStone = (types: BuildingTypeId[]): BuildingTypeId[] =>
      types.filter(
        type =>
          type !== B.quarry &&
          goodCount(buildingDef(type).cost, Good.stone) > 0,
      );
    expect(ofStone(startsAt(minutes(11))).length).toBeGreaterThan(0);
    expect(ofStone(startsAt(minutes(12)))).toEqual([]);
  });

  it('leaves a sulfur quarry waiting behind what its plan puts first', () => {
    const match = createMatch({
      seed: 1,
      seats: 1,
      difficulty: Difficulty.hard,
    });
    match.run(minutes(22));
    const saved = serializeWorld(match.world);
    const starts = (buildOrder: readonly AiPlanStep[]): BuildingTypeId[] => {
      const world = deserializeWorld(saved);
      // Two logs: enough for a quarry, not for a fort.
      for (const b of world.buildings.values()) {
        b.stock[Good.log] = b.type === B.headquarters ? 2 : 0;
        b.outputs[Good.log] = 0;
        if (b.type === B.quarry) world.buildings.delete(b.id);
      }
      const player = world.players[0]!;
      const brain = computerBrain(player, {
        profile: {
          ...aiProfile(Difficulty.hard),
          buildOrder,
          maxSites: 20,
          maxForts: 0,
        },
      });
      const out: BuildingTypeId[] = [];
      for (let i = 0; i < AI_BEAT_TICKS * 4; i++) {
        for (const cmd of brain.decide(world)) {
          if (cmd.kind === K.build) out.push(cmd.building);
        }
        world.tick++;
      }
      return out;
    };
    const fort = {building: B.fort, count: 9, from: Tier.village};
    const sulfur = {
      building: B.quarry,
      count: 1,
      from: Tier.province,
      sulfur: true,
    };
    expect(starts([sulfur])).toContain(B.quarry);
    expect(starts([fort, sulfur])).not.toContain(B.quarry);
  });

  it('builds a step that waits for an army only once it has one', () => {
    const starts = (
      soldiers: number,
      policy: World['players'][number]['warriorPolicy'] = 0,
      classArmy?: number,
    ): BuildingTypeId[] => {
      const {world} = createMatch({seed: 1, seats: 1});
      world.players[0]!.warriorPolicy = policy;
      const home = [...world.buildings.values()].find(
        b => b.type === B.headquarters,
      )!;
      home.stock[Good.log] = 40;
      home.stock[Good.stone] = 40;
      for (const u of world.units.values()) {
        if (u.kind === U.ashigaru) world.units.delete(u.id);
      }
      for (let i = 0; i < soldiers; i++) {
        spawnUnit(world, U.ashigaru, 0, home.x + 0.5, home.y - 1.5);
      }
      const brain = computerBrain(world.players[0]!, {
        profile: {
          ...aiProfile(Difficulty.normal),
          buildOrder: [
            {
              building: B.quarry,
              count: 1,
              from: Tier.village,
              army: 5,
              ...(classArmy === undefined ? {} : {classArmy}),
            },
            {building: B.woodcutter, count: 1, from: Tier.village},
          ],
          maxSites: 20,
          maxForts: 0,
        },
      });
      const out: BuildingTypeId[] = [];
      for (let i = 0; i < AI_BEAT_TICKS * 4; i++) {
        for (const cmd of brain.decide(world)) {
          if (cmd.kind === K.build) out.push(cmd.building);
        }
        world.tick++;
      }
      return out;
    };
    // Short of it the step is passed over, and holds up nothing after it.
    expect(starts(4)).not.toContain(B.quarry);
    expect(starts(4)).toContain(B.woodcutter);
    expect(starts(5)[0]).toBe(B.quarry);
    // A warrior class waits for as many, unless the step says how many.
    const {warriorClass, warriorFarmers} = Policy;
    expect(starts(4, warriorClass)).not.toContain(B.quarry);
    expect(starts(0, warriorClass, 0)[0]).toBe(B.quarry);
    expect(starts(2, warriorClass, 3)).not.toContain(B.quarry);
    expect(starts(3, warriorClass, 3)[0]).toBe(B.quarry);
    expect(starts(4, warriorFarmers, 3)).not.toContain(B.quarry);
  });

  it('does not take a sulfur quarry for one that gives stone', () => {
    const match = createMatch({seed: 1, seats: 1, difficulty: Difficulty.hard});
    const sulfur = {
      building: B.quarry,
      count: 1,
      from: Tier.province,
      sulfur: true,
    };
    match.run(minutes(22));
    const {world} = match;
    const {map} = world;
    for (const b of world.buildings.values()) {
      if (b.type === B.quarry) world.buildings.delete(b.id);
      if (b.type === B.headquarters) {
        Object.assign(b.stock, {[Good.log]: 40, [Good.stone]: 40});
      }
    }
    const brain = computerBrain(world.players[0]!, {
      profile: {
        ...aiProfile(Difficulty.hard),
        buildOrder: [
          sulfur,
          {building: B.quarry, count: 1, from: Tier.village},
        ],
        maxSites: 20,
        maxForts: 0,
      },
    });
    for (let i = 0; i < minutes(2); i++) {
      tickWorld(
        world,
        brain.decide(world).map(cmd => ({playerId: 0, cmd})),
      );
    }
    const kinds = [...world.buildings.values()]
      .filter(b => b.type === B.quarry)
      .map(b => (rockWithin(map, b) > 0 ? 'stone' : 'sulfur'));
    expect(kinds.sort()).toEqual(['stone', 'sulfur']);
  });

  it('orders the smithy only to change what it makes', () => {
    const match = createMatch({seed: 1, seats: 2});
    // Each seat's smithy set to make armour first: the brain wants spears.
    for (const p of match.world.players) {
      p.smithy = [{good: Good.armour, keep: 9}];
    }
    let orders = 0;
    let idle = 0;
    for (let t = 0; t < minutes(16); t++) {
      const before = match.world.players.map(p => JSON.stringify(p.smithy));
      for (const {playerId, cmd} of match.step()) {
        if (cmd.kind !== K.setSmithyPriorities) continue;
        orders++;
        const after = JSON.stringify(match.world.players[playerId]!.smithy);
        if (after === before[playerId]) idle++;
      }
    }
    expect(orders).toBeGreaterThanOrEqual(2);
    expect(idle).toBe(0);
  });

  it('forges its first spear by minute 16', () => {
    // Seed 1 has its iron far off in the mountains: it has to be looked for,
    // and the shovel for it saved.
    const match = createMatch({seed: 1, seats: 2});
    match.run(minutes(16));
    for (const record of match.seats) {
      expect(record.milestones.firstPigIron).toBeLessThan(minutes(13));
      expect(record.milestones.firstSpearForged).toBeLessThan(minutes(16));
    }
  });
});
