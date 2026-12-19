/**
 * The computer seat's two permanent choices: how it takes them, and how it
 * plays to each, one behaviour at a time on a small field. Which choices win
 * over many matches is tools/ai/duel.ts's to measure.
 */
import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../commands.ts';
import {AI_BEAT_TICKS, aiProfile, type AiProfile} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {addGoods} from '../defs/goods.ts';
import {MISSION_DEFS} from '../defs/missions.ts';
import {minutes} from '../defs/time.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, DifficultyId, PolicyId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {bareWorld, lookOver} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Building, type World} from '../world.ts';
import {computerBrain} from './brain.ts';

/** Seat 0 plays at `difficulty` from tier II, with the policies given; two
 * seats on open ground, their headquarters in opposite corners. Tick 20
 * minutes is the start of an autumn, 18 of a summer. */
function field(difficulty: DifficultyId, ...policies: PolicyId[]): World {
  const world = bareWorld(2, 96);
  const seat = world.players[0]!;
  seat.kind = PlayerKind.ai;
  seat.difficulty = difficulty;
  seat.tier = Tier.domain;
  for (const p of policies) {
    if (p === Policy.guilds || p === Policy.freeMarkets) seat.economyPolicy = p;
    else seat.warriorPolicy = p;
  }
  world.starts = [
    {x: 30, y: 30},
    {x: 96, y: 96},
  ];
  put(world, B.headquarters, 0, 30, 30);
  put(world, B.headquarters, 1, 96, 96);
  world.tick = minutes(18);
  return world;
}

function put(
  world: World,
  type: BuildingTypeId,
  owner: number,
  x: number,
  y: number,
): Building {
  return placeBuilding(world, type, owner, x, y, {built: true});
}

function muster(
  world: World,
  owner: number,
  x: number,
  y: number,
  n: number,
  kind: number = U.ashigaru,
): number[] {
  return Array.from({length: n}, (_, i) => {
    const u = spawnUnit(
      world,
      kind as typeof U.ashigaru,
      owner,
      x + (i % 5) + 0.5,
      y + Math.floor(i / 5) + 0.5,
    );
    return u.id;
  });
}

/** By world: the rival buildings round which seat 0 has looked. */
const scouted = new WeakMap<World, {x: number; y: number}[]>();

/** What seat 0 orders over `beats` beats, the world standing still but for
 * the tick. */
function orders(world: World, beats = 8, profile?: AiProfile): SimCommand[] {
  const brain = computerBrain(world.players[0]!, profile ? {profile} : {});
  lookOver(world, brain, scouted.get(world) ?? []);
  const from = world.tick;
  const out: SimCommand[] = [];
  for (let i = 0; i < AI_BEAT_TICKS * beats; i++) {
    world.tick = from + i;
    out.push(...brain.decide(world));
  }
  world.tick = from;
  return out;
}

function chosen(commands: readonly SimCommand[]): number[] {
  return [
    ...new Set(
      commands.flatMap(c => (c.kind === K.choosePolicy ? [c.policy] : [])),
    ),
  ].sort((a, b) => a - b);
}

/** A rival building that a lookout of seat 0's can see. */
function seenRival(world: World, type: BuildingTypeId, x = 52, y = 36) {
  const b = put(world, type, 1, x, y);
  muster(world, 0, x - 6, y - 1, 1);
  const spots = scouted.get(world) ?? [];
  spots.push(footprintCentre(footprintOf(b)));
  scouted.set(world, spots);
  return b;
}

function strikes(commands: readonly SimCommand[], target: Building): boolean {
  const door = footprintCentre(footprintOf(target));
  const near = buildingDef(target.type).size + 3;
  return commands.some(
    c =>
      (c.kind === K.attackTarget && c.targetId === target.id) ||
      (c.kind === K.attackMove &&
        Math.hypot(c.x - door.x, c.y - door.y) < near),
  );
}

describe('choosing', () => {
  const odds = (warriorClass: number, freeMarkets: number): AiProfile => ({
    ...aiProfile(Difficulty.normal),
    policyOdds: {warriorClass, freeMarkets},
  });

  it('takes both as soon as tier II opens them', () => {
    const world = field(Difficulty.normal);
    expect(chosen(orders(world, 8, odds(1, 1)))).toEqual([
      Policy.freeMarkets,
      Policy.warriorClass,
    ]);
    expect(chosen(orders(world, 8, odds(0, 0)))).toEqual([
      Policy.guilds,
      Policy.warriorFarmers,
    ]);
    world.players[0]!.tier = Tier.village;
    expect(chosen(orders(world))).toEqual([]);
  });

  it('gives no other order in the beat it chooses, before the choice holds', () => {
    // No rice and no paddies: a warrior class could pay nobody, though a
    // seat with no army policy yet pays no stipend.
    const world = field(Difficulty.normal, Policy.guilds);
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    put(world, B.fort, 0, 40, 22);
    muster(world, 0, 30, 36, 24, U.settler);
    addGoods(hq.stock, Good.spear, 4);
    const brain = computerBrain(world.players[0]!, {profile: odds(1, 1)});
    lookOver(world, brain, []);
    const from = world.tick;
    const beats: SimCommand[][] = [];
    for (let i = 0; i < AI_BEAT_TICKS * 8; i++) {
      world.tick = from + i;
      beats.push(brain.decide(world));
    }
    const choosing = beats.filter(b => b.some(c => c.kind === K.choosePolicy));
    expect(choosing).not.toEqual([]);
    for (const beat of choosing) {
      expect(beat.filter(c => c.kind !== K.choosePolicy)).toEqual([]);
    }
  });

  it('asks again only for what the sim has not taken', () => {
    const world = field(Difficulty.normal, Policy.warriorFarmers);
    expect(chosen(orders(world, 8, odds(1, 1)))).toEqual([Policy.freeMarkets]);
  });

  it('takes none in a mission that has no policies', () => {
    const world = field(Difficulty.normal);
    world.missionId = MISSION_DEFS.findIndex(d => d.policies !== true);
    expect(world.missionId).toBeGreaterThanOrEqual(0);
    expect(chosen(orders(world))).toEqual([]);
  });

  it("varies with the match's dice at Normal and Hard, and not at Easy", () => {
    for (const difficulty of [Difficulty.normal, Difficulty.hard]) {
      const seen = new Map<number, number>();
      for (let state = 0; state < 40; state++) {
        const world = field(difficulty);
        world.rngState = state * 7919;
        for (const p of chosen(orders(world, 2))) {
          seen.set(p, (seen.get(p) ?? 0) + 1);
        }
      }
      for (const p of [
        Policy.guilds,
        Policy.freeMarkets,
        Policy.warriorFarmers,
        Policy.warriorClass,
      ]) {
        expect(seen.get(p) ?? 0).toBeGreaterThanOrEqual(8);
      }
    }
    for (let state = 0; state < 10; state++) {
      const world = field(Difficulty.easy);
      world.rngState = state * 7919;
      expect(chosen(orders(world, 8))).toEqual([
        Policy.guilds,
        Policy.warriorFarmers,
      ]);
    }
  });
});

describe('the rice order', () => {
  const firsts = (commands: readonly SimCommand[]) =>
    commands.flatMap(c =>
      c.kind === K.setDistribution && c.good === Good.rice ? [c.order[0]] : [],
    );

  it('a warrior class puts stipends first, until the order holds', () => {
    const world = field(Difficulty.normal, Policy.warriorClass, Policy.guilds);
    const asked = orders(world);
    expect(firsts(asked)).not.toEqual([]);
    expect(new Set(firsts(asked))).toEqual(new Set([Consumer.stipends]));
    // Once the order holds, it asks no more.
    const order = asked.find(c => c.kind === K.setDistribution)!;
    tickWorld(world, [{playerId: 0, cmd: order}]);
    expect(firsts(orders(world))).toEqual([]);
  });

  it('warrior-farmers leave the order as it is', () => {
    const world = field(
      Difficulty.normal,
      Policy.warriorFarmers,
      Policy.guilds,
    );
    expect(firsts(orders(world))).toEqual([]);
  });
});

describe('warrior-farmers', () => {
  /** A fort with a paddy beside it, and fit ashigaru at home. */
  function farm(...policies: PolicyId[]) {
    const world = field(Difficulty.normal, ...policies);
    const fort = put(world, B.fort, 0, 40, 30);
    put(world, B.ricePaddy, 0, 44, 30);
    const far = put(world, B.watchtower, 0, 22, 44);
    const ids = muster(world, 0, 34, 36, 8);
    return {world, fort, far, ids};
  }

  function garrisoned(commands: readonly SimCommand[], b: Building) {
    return commands.flatMap(c =>
      c.kind === K.garrison && c.buildingId === b.id ? c.unitIds : [],
    );
  }

  it('keeps five ashigaru in a stronghold by its paddies, and none in one away from them', () => {
    const {world, fort, far, ids} = farm(Policy.warriorFarmers, Policy.guilds);
    const out = orders(world);
    // The world stands still: the same order is given every think.
    const sent = [...new Set(garrisoned(out, fort))];
    expect(sent).toHaveLength(5);
    expect(ids).toEqual(expect.arrayContaining(sent));
    expect(garrisoned(out, far)).toEqual([]);
  });

  it('sends no more into the stronghold by its paddies than it holds, with the wounded going in too', () => {
    const {world, fort, ids} = farm(Policy.warriorFarmers, Policy.guilds);
    // The fort is also where the wounded go: three of them.
    for (const id of ids.slice(0, 3)) {
      const u = world.units.get(id)!;
      u.hp = u.maxHp * 0.2;
    }
    const sent = new Set(garrisoned(orders(world), fort));
    expect(sent.size).toBeLessThanOrEqual(buildingDef(fort.type).garrison);
  });

  it('calls out only those over the five once they are in', () => {
    const calledOut = (policy: PolicyId): number => {
      const {world, fort, ids} = farm(policy, Policy.guilds);
      for (const id of ids.slice(0, 7)) {
        const u = world.units.get(id)!;
        u.inside = true;
        u.homeId = fort.id;
      }
      const out = orders(world).filter(
        c => c.kind === K.ungarrison && c.buildingId === fort.id,
      );
      return Math.max(
        0,
        ...out.map(c => (c.kind === K.ungarrison ? c.count : 0)),
      );
    };
    expect(calledOut(Policy.warriorFarmers)).toBe(2);
    expect(calledOut(Policy.warriorClass)).toBe(7);
  });

  it('calls out no ashigaru of the five, whoever else is in with them', () => {
    const {world, fort, ids} = farm(Policy.warriorFarmers, Policy.guilds);
    const guest = muster(world, 0, 34, 40, 1, U.samurai);
    // All are fit, so they leave by id: the ashigaru first.
    const inside = [...ids.slice(0, 5), ...guest].map(id => {
      const u = world.units.get(id)!;
      u.inside = true;
      u.homeId = fort.id;
      return u;
    });
    const count = Math.max(
      0,
      ...orders(world).map(c =>
        c.kind === K.ungarrison && c.buildingId === fort.id ? c.count : 0,
      ),
    );
    const leaving = inside.slice(0, count);
    expect(leaving.filter(u => u.kind === U.ashigaru)).toEqual([]);
  });

  it('is left to warrior-farmers: a warrior class keeps its army in the field', () => {
    const {world, fort} = farm(Policy.warriorClass, Policy.guilds);
    expect(garrisoned(orders(world), fort)).toEqual([]);
  });

  it('sets out on nothing in autumn, and does in summer', () => {
    const attacks = (tick: number, policy: PolicyId): boolean => {
      const world = field(Difficulty.normal, policy, Policy.guilds);
      const target = seenRival(world, B.watchtower);
      muster(world, 0, 34, 36, 12);
      world.tick = tick;
      return strikes(orders(world), target);
    };
    expect(attacks(minutes(18), Policy.warriorFarmers)).toBe(true);
    expect(attacks(minutes(20), Policy.warriorFarmers)).toBe(false);
    expect(attacks(minutes(20), Policy.warriorClass)).toBe(true);
  });
});

describe('a warrior class', () => {
  it("strikes a warrior-farmer's fort in autumn, as Hard does", () => {
    /** A rival fort holds 5 and 2 more out of sight: Normal wants 10.5 and
     * 3 for home. With half the garrison away it wants 6.75. */
    const raid = (own: PolicyId, tick: number): boolean => {
      const world = field(Difficulty.normal, own, Policy.guilds);
      world.players[1]!.warriorPolicy = Policy.warriorFarmers;
      const target = seenRival(world, B.fort);
      muster(world, 0, 34, 36, 12);
      world.tick = tick;
      return strikes(orders(world), target);
    };
    expect(raid(Policy.warriorClass, minutes(20))).toBe(true);
    expect(raid(Policy.warriorClass, minutes(22))).toBe(false);
  });

  /** A town at tier III with hands to spare, gear in store, `paddies` and
   * `rice`. */
  function armoury(policy: PolicyId, rice: number, paddies = 8) {
    const world = field(Difficulty.normal, policy, Policy.guilds);
    world.players[0]!.tier = Tier.province;
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    put(world, B.fort, 0, 40, 22);
    put(world, B.castle, 0, 22, 40);
    put(world, B.tatara, 0, 44, 40);
    put(world, B.swordsmith, 0, 48, 40);
    muster(world, 0, 30, 36, 24, U.settler);
    muster(world, 0, 34, 44, 6);
    for (let i = 0; i < paddies; i++)
      put(world, B.ricePaddy, 0, 20 + 4 * i, 60);
    for (const good of [Good.spear, Good.sword, Good.armour, Good.horse]) {
      addGoods(hq.stock, good, 2);
    }
    addGoods(hq.stock, Good.rice, rice);
    return world;
  }

  function armed(world: World): number[] {
    return orders(world).flatMap(c =>
      c.kind === K.assembleSoldier ? [c.unit] : [],
    );
  }

  it('arms samurai, where warrior-farmers arm ashigaru', () => {
    expect(armed(armoury(Policy.warriorClass, 40))).toContain(U.samurai);
    const farmers = armed(armoury(Policy.warriorFarmers, 40));
    expect(farmers).not.toContain(U.samurai);
    expect(farmers).toContain(U.ashigaru);
  });

  it('arms nobody it could not pay', () => {
    // Six ashigaru and a samurai draw 3 + 1 rice a minute. A paddy grows
    // 1.5: three paddies pay for it...
    expect(armed(armoury(Policy.warriorClass, 40, 2))).toEqual([]);
    expect(armed(armoury(Policy.warriorClass, 40, 3))).not.toEqual([]);
    // ...and a minute of it, 4 rice, is in store.
    expect(armed(armoury(Policy.warriorClass, 3))).toEqual([]);
    expect(armed(armoury(Policy.warriorClass, 4))).not.toEqual([]);
    // Warrior-farmers' ashigaru draw no stipend.
    expect(armed(armoury(Policy.warriorFarmers, 0, 0))).toContain(U.ashigaru);
  });

  it('plans a swordsmith and a castle town that warrior-farmers do not', () => {
    for (const difficulty of [Difficulty.normal, Difficulty.hard]) {
      const steps = aiProfile(difficulty).buildOrder;
      const only = steps
        .filter(s => s.policy === Policy.warriorClass)
        .map(s => s.building);
      expect(only).toEqual(
        expect.arrayContaining([B.swordsmith, B.castleTown]),
      );
      // No paddies or fisheries of its own to pay stipends: their workers
      // took the room under the population cap its soldiers needed, and it
      // lost nine matches in ten to warrior-farmers.
      expect(only).not.toContain(B.ricePaddy);
      expect(only).not.toContain(B.fishery);
    }
  });
});

describe('the markets', () => {
  it('a seat down to its castle pulls its market down once', () => {
    const world = bareWorld(2, 96);
    const seat = world.players[0]!;
    seat.kind = PlayerKind.ai;
    seat.difficulty = Difficulty.normal;
    seat.economyPolicy = Policy.freeMarkets;
    put(world, B.headquarters, 1, 80, 80);
    const castle = put(world, B.castle, 0, 30, 30);
    castle.inputs = {[Good.rice]: 5};
    const market = put(world, B.market, 0, 40, 30);
    const [merchant] = muster(world, 0, 41, 34, 1, U.settler);
    market.workerId = merchant!;
    world.tick = minutes(18);
    const pulled = orders(world, 1).filter(
      c => c.kind === K.demolish && c.buildingId === market.id,
    );
    expect(pulled).toHaveLength(1);
  });

  it('free markets build a market early, guilds late, and Easy none', () => {
    const order = aiProfile(Difficulty.normal).buildOrder;
    const at = (policy: PolicyId) =>
      order.findIndex(s => s.building === B.market && s.policy === policy);
    expect(at(Policy.freeMarkets)).toBeGreaterThanOrEqual(0);
    expect(at(Policy.guilds)).toBeGreaterThan(at(Policy.freeMarkets));
    expect(
      aiProfile(Difficulty.easy).buildOrder.some(s => s.building === B.market),
    ).toBe(false);
  });

  /** A seat with a market and `sake` in store. */
  function sales(
    policy: PolicyId,
    sake: number,
    army: PolicyId = Policy.warriorFarmers,
  ): number[] {
    const world = field(Difficulty.normal, army, policy);
    put(world, B.fort, 0, 40, 22);
    const market = put(world, B.market, 0, 40, 30);
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    addGoods(hq.stock, Good.sake, sake);
    const set = orders(world).filter(
      c => c.kind === K.setMarketSales && c.buildingId === market.id,
    );
    const last = set.at(-1);
    return last?.kind === K.setMarketSales ? [...last.goods] : [];
  }

  it('the guilds sell sake over what ranks need, and free markets keep it', () => {
    expect(sales(Policy.guilds, 20)).toContain(Good.sake);
    expect(sales(Policy.guilds, 4)).not.toContain(Good.sake);
    expect(sales(Policy.freeMarkets, 20)).not.toContain(Good.sake);
  });

  it('a warrior class holds its steel and horses for samurai from the day it is chosen', () => {
    const farmers = sales(Policy.freeMarkets, 0);
    expect(farmers).toContain(Good.steel);
    expect(farmers).toContain(Good.horse);
    const warriors = sales(Policy.freeMarkets, 0, Policy.warriorClass);
    expect(warriors).not.toContain(Good.steel);
    expect(warriors).not.toContain(Good.horse);
  });
});
