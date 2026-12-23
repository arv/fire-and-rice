/**
 * What sets Easy and Hard apart from Normal, one behaviour at a time on a
 * small field, and that Normal plays as it did. The long runs of the
 * difficulties against each other are tools/ai/duel.ts.
 */
import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../commands.ts';
import {
  AI_BEAT_TICKS,
  AI_SIEGE_DISTANCE,
  AI_SIEGE_PATIENCE,
  aiProfile,
  type AiProfile,
} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {minutes} from '../defs/time.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Difficulty from '../ids/difficultyEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, DifficultyId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {getSlice} from '../systems/system.ts';
import {weatherSlice} from '../systems/weather.ts';
import {bareWorld, lookOver} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Building, type World} from '../world.ts';
import {computerBrain} from './brain.ts';
import {createMatch} from './match.ts';

/** Seat 0 plays at `difficulty`; two seats on open ground, their
 * headquarters in opposite corners. Tick 20 minutes is the start of an
 * autumn (a year is eight minutes). */
function field(difficulty: DifficultyId | 0): World {
  const world = bareWorld(2, 96);
  world.players[0]!.kind = PlayerKind.ai;
  world.players[0]!.difficulty = difficulty;
  world.starts = [
    {x: 30, y: 30},
    {x: 96, y: 96},
  ];
  put(world, B.headquarters, 0, 30, 30);
  put(world, B.headquarters, 1, 96, 96);
  world.tick = minutes(20);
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
    if (kind === U.musketeer) u.ammo = 3;
    return u.id;
  });
}

/** A brain for seat 0, and what it orders over `beats` beats, the world
 * standing still but for the tick. */
function session(world: World): {
  think: (beats: number) => SimCommand[];
} {
  const brain = computerBrain(world.players[0]!);
  lookOver(world, brain, scouted.get(world) ?? []);
  return {
    think(beats) {
      const from = world.tick;
      const out: SimCommand[] = [];
      for (let i = 0; i < AI_BEAT_TICKS * beats; i++) {
        world.tick = from + i;
        out.push(...brain.decide(world));
      }
      world.tick = from + AI_BEAT_TICKS * beats;
      return out;
    },
  };
}

function orders(world: World, beats = 8): SimCommand[] {
  const s = session(world);
  const at = world.tick;
  const out = s.think(beats);
  world.tick = at;
  return out;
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

function attackMoves(commands: readonly SimCommand[]) {
  return commands.filter(
    (c): c is Extract<SimCommand, {kind: typeof K.attackMove}> =>
      c.kind === K.attackMove,
  );
}

/** By world: the rival buildings round which seat 0 has looked. */
const scouted = new WeakMap<World, {x: number; y: number}[]>();

/** A rival building that a lookout of seat 0's can see, and round which a
 * scout of its has looked before each brain begins. */
function seenRival(world: World, type: BuildingTypeId, x = 52, y = 36) {
  const b = put(world, type, 1, x, y);
  muster(world, 0, x - 6, y - 1, 1);
  const spots = scouted.get(world) ?? [];
  spots.push(footprintCentre(footprintOf(b)));
  scouted.set(world, spots);
  return b;
}

describe('the difficulty profiles', () => {
  it("pin Normal's numbers and its plan", () => {
    const normal: AiProfile = aiProfile(Difficulty.normal);
    const {buildOrder, ...numbers} = normal;
    expect(aiProfile(0)).toEqual(normal);
    expect(numbers).toEqual({
      maxSites: 2,
      carriersVillage: 6,
      carriersDomain: 9,
      fortFromTick: 0,
      maxForts: 3,
      castleFromTick: minutes(12),
      weirs: true,
      armyMax: 28,
      firstGuard: 8,
      earliestAttackTick: minutes(6),
      attackRatio: 1.5,
      retreatRatio: 0.8,
      raidStrength: 6,
      assaultStrength: 10,
      headquartersStrength: 14,
      unseenGuard: 2,
      headquartersGuard: 5,
      homeGuard: 3,
      lossBelief: 0.5,
      lossTicks: minutes(2),
      finishes: false,
      economyBeats: 2,
      winterRice: 0,
      autumnStrike: false,
      // Raids for rice each autumn (Erik, 2026-12-09).
      riceRaiders: 2,
      muskets: false,
      siege: false,
      policyOdds: {warriorClass: 0.5, freeMarkets: 0.5},
      stipendShare: 1,
    });
    // 31 for every seat, and 4 more for one policy or another.
    expect(buildOrder).toHaveLength(35);
    expect(buildOrder.filter(s => s.policy === undefined)).toHaveLength(31);
    expect(
      buildOrder.map(s => [s.building, s.count, s.from]).slice(0, 12),
    ).toEqual([
      [B.woodcutter, 1, 1],
      [B.ricePaddy, 1, 1],
      [B.woodcutter, 2, 1],
      [B.ricePaddy, 2, 1],
      [B.quarry, 1, 1],
      [B.fishery, 1, 1],
      [B.fort, 1, 1],
      [B.charcoalKiln, 1, 2],
      [B.ironSandPit, 1, 2],
      [B.tatara, 1, 2],
      [B.charcoalKiln, 2, 2],
      [B.smithy, 1, 2],
    ]);
    expect(buildOrder.some(s => s.sulfur)).toBe(false);
    // Prestige from the third tier: tea for ceremonies.
    expect(
      buildOrder
        .filter(
          s => s.building === B.teaPlantation || s.building === B.teaHouse,
        )
        .map(s => [s.building, s.count, s.from]),
    ).toEqual([
      [B.teaPlantation, 2, 3],
      [B.teaHouse, 1, 3],
    ]);
  });

  it('give Easy a slow, short town and a late first attack', () => {
    const easy = aiProfile(Difficulty.easy);
    const normal = aiProfile(Difficulty.normal);
    expect(easy.earliestAttackTick).toBe(minutes(30));
    expect(easy.maxSites).toBe(1);
    expect(easy.economyBeats).toBeGreaterThan(normal.economyBeats);
    expect(easy.armyMax).toBeLessThan(normal.armyMax);
    expect(easy.buildOrder.length).toBeLessThan(normal.buildOrder.length);
    // No planning for the seasons, no raids, no muskets, no siege.
    expect(easy).toMatchObject({
      winterRice: 0,
      autumnStrike: false,
      riceRaiders: 0,
      muskets: false,
      siege: false,
    });
  });

  it('give Hard the seasons, the muskets and the siege', () => {
    const hard = aiProfile(Difficulty.hard);
    expect(hard).toMatchObject({
      autumnStrike: true,
      muskets: true,
      siege: true,
    });
    expect(hard.winterRice).toBeGreaterThan(0);
    const steps = hard.buildOrder.map(s => s.building);
    for (const type of [B.market, B.powderMill, B.harbour]) {
      expect(steps).toContain(type);
    }
    expect(hard.buildOrder.some(s => s.sulfur)).toBe(true);
  });

  // A mission may keep the policies from it, and then no step marked for one
  // is ever built.
  it("give Hard every building of Normal's town without a policy", () => {
    const kinds = (d: DifficultyId): Set<BuildingTypeId> =>
      new Set(
        aiProfile(d)
          .buildOrder.filter(s => s.policy === undefined)
          .map(s => s.building),
      );
    expect([...kinds(Difficulty.hard)]).toEqual(
      expect.arrayContaining([...kinds(Difficulty.normal)]),
    );
  });
});

describe('Easy', () => {
  it('does not attack before minute 30, and does after', () => {
    const world = field(Difficulty.easy);
    const target = seenRival(world, B.watchtower);
    muster(world, 0, 34, 36, 20);
    world.tick = minutes(29);
    expect(strikes(orders(world), target)).toBe(false);
    world.tick = minutes(30);
    expect(strikes(orders(world), target)).toBe(true);
  });

  it('wants twice what it expects to meet, where Normal wants one and a half', () => {
    // A tower is taken to hold 2 and 2 more out of sight: 4. With 3 at
    // home, Normal needs 6 + 3 = 9 and Easy 8 + 3 = 11.
    const sixteen = (difficulty: DifficultyId): boolean => {
      const world = field(difficulty);
      const target = seenRival(world, B.watchtower);
      muster(world, 0, 34, 36, 9);
      world.tick = minutes(31);
      return strikes(orders(world), target);
    };
    expect(sixteen(Difficulty.normal)).toBe(true);
    expect(sixteen(Difficulty.easy)).toBe(false);
  });

  it('still builds and defends itself', () => {
    const match = createMatch({
      seed: 7,
      seats: 2,
      mapSize: 80,
      difficulties: [Difficulty.easy, Difficulty.normal],
    });
    match.run(minutes(14));
    const count = (seat: number): number =>
      [...match.world.buildings.values()].filter(
        b => b.owner === seat && !b.dead,
      ).length;
    // Easy has a town, but a smaller one than Normal at the same minute.
    expect(count(0)).toBeGreaterThanOrEqual(10);
    expect(count(0)).toBeLessThan(count(1));
    expect(match.seats[0]!.milestones.firstAttack).toBeUndefined();
    expect(match.seats[0]!.milestones.tierII).toBeDefined();
    expect(match.seats[0]!.milestones.firstHarvest).toBeDefined();

    // And at home it fights what comes.
    const world = field(Difficulty.easy);
    const mine = muster(world, 0, 30, 36, 6);
    muster(world, 1, 38, 31, 2);
    const march = orders(world).find(c => c.kind === K.attackMove);
    expect(march?.kind === K.attackMove && march.unitIds).toEqual(
      expect.arrayContaining(mine),
    );
  });
});

describe('Hard in autumn', () => {
  /** A rival fort holds 5 and 2 more out of sight: Normal wants 10.5 and 3
   * for home. With half the garrison away it wants 6.75. */
  function raid(
    difficulty: DifficultyId,
    policy: number,
    tick: number,
  ): boolean {
    const world = field(difficulty);
    world.players[1]!.warriorPolicy = policy as 0;
    const target = seenRival(world, B.fort);
    muster(world, 0, 34, 36, 12);
    world.tick = tick;
    return strikes(orders(world), target);
  }

  it('strikes a warrior-farmer fort while half its garrison is away', () => {
    const autumn = minutes(20);
    expect(raid(Difficulty.hard, Policy.warriorFarmers, autumn)).toBe(true);
  });

  it('waits out the other seasons, and for rivals who are not farmers', () => {
    expect(raid(Difficulty.hard, Policy.warriorFarmers, minutes(18))).toBe(
      false,
    );
    expect(raid(Difficulty.hard, Policy.warriorFarmers, minutes(22))).toBe(
      false,
    );
    expect(raid(Difficulty.hard, Policy.warriorClass, minutes(20))).toBe(false);
    expect(raid(Difficulty.hard, 0, minutes(20))).toBe(false);
  });

  it('is not done by Normal or Easy', () => {
    expect(raid(Difficulty.normal, Policy.warriorFarmers, minutes(20))).toBe(
      false,
    );
    expect(
      raid(Difficulty.easy, Policy.warriorFarmers, minutes(40) + minutes(4)),
    ).toBe(false);
  });
});

describe('Hard with muskets', () => {
  /** 4 ashigaru and 8 musketeers against a tower: enough with the guns, not
   * without. */
  function raid(difficulty: DifficultyId, rain: boolean): boolean {
    const world = field(difficulty);
    getSlice(world, weatherSlice).rain = rain;
    const target = seenRival(world, B.watchtower);
    muster(world, 0, 34, 36, 4);
    muster(world, 0, 34, 38, 8, U.musketeer);
    return strikes(orders(world), target);
  }

  it('sets out on a dry day, and waits for one when it rains', () => {
    expect(raid(Difficulty.hard, false)).toBe(true);
    expect(raid(Difficulty.hard, true)).toBe(false);
  });

  it('leaves the rain to Normal, which has no muskets of its own', () => {
    expect(raid(Difficulty.normal, true)).toBe(true);
  });

  it('fires a volley at soldiers coming at its town, which Normal does not', () => {
    const volleys = (difficulty: DifficultyId): number => {
      const world = field(difficulty);
      muster(world, 0, 30, 36, 3, U.musketeer);
      muster(world, 0, 30, 38, 4);
      muster(world, 1, 33, 38, 2);
      return orders(world).filter(c => c.kind === K.useAbility).length;
    };
    expect(volleys(Difficulty.hard)).toBeGreaterThan(0);
    expect(volleys(Difficulty.normal)).toBe(0);
  });

  it('keeps a musketeer with no powder out of the attack', () => {
    const world = field(Difficulty.hard);
    const target = seenRival(world, B.watchtower);
    muster(world, 0, 34, 36, 4);
    for (const id of muster(world, 0, 34, 38, 8, U.musketeer)) {
      world.units.get(id)!.ammo = 0;
    }
    expect(strikes(orders(world), target)).toBe(false);
  });
});

describe('Hard at a castle', () => {
  function besiege(difficulty: DifficultyId) {
    const world = field(difficulty);
    const castle = seenRival(world, B.castle, 50, 40);
    // A castle holds 10, and 2 more out of sight: 18 and 3 to keep home.
    muster(world, 0, 33, 34, 32);
    return {world, castle, s: session(world)};
  }

  it('camps out of range of the walls and does not storm at once', () => {
    const {world, castle, s} = besiege(Difficulty.hard);
    const out = s.think(8);
    expect(strikes(out, castle)).toBe(false);
    const march = attackMoves(out).at(0)!;
    expect(march).toBeDefined();
    const walls = footprintOf(castle);
    const gapX = Math.max(
      walls.x - march.x,
      march.x - (walls.x + walls.side),
      0,
    );
    const gapY = Math.max(
      walls.y - march.y,
      march.y - (walls.y + walls.side),
      0,
    );
    expect(Math.hypot(gapX, gapY)).toBeGreaterThanOrEqual(
      AI_SIEGE_DISTANCE - 2,
    );
    expect(world.tick).toBeGreaterThan(0);
  });

  it('storms after the siege has had its time', () => {
    const {world, castle, s} = besiege(Difficulty.hard);
    s.think(8);
    // The army is at the camp.
    const camp = attackMoves(s.think(1)).at(0);
    for (const u of world.units.values()) {
      if (u.owner !== 0 || u.kind !== U.ashigaru) continue;
      u.x = camp ? camp.x + 0.5 : 55.5;
      u.y = camp ? camp.y + 0.5 : 40.5;
    }
    world.tick += AI_SIEGE_PATIENCE;
    expect(strikes(s.think(8), castle)).toBe(true);
  });

  it('sends nobody to its camp in autumn under warrior-farmers', () => {
    const {world, s} = besiege(Difficulty.hard);
    const seat = world.players[0]!;
    seat.tier = Tier.domain;
    seat.warriorPolicy = Policy.warriorFarmers;
    seat.economyPolicy = Policy.guilds;
    // Camped in summer...
    world.tick = minutes(18);
    expect(attackMoves(s.think(8))).not.toEqual([]);
    // ...and in autumn more come home, but stay there.
    world.tick = minutes(20);
    const late = new Set(muster(world, 0, 33, 40, 10));
    const sent = attackMoves(s.think(8)).flatMap(c => c.unitIds);
    expect(sent.filter(id => late.has(id))).toEqual([]);
  });

  it('is what Normal skips: it storms the castle at once', () => {
    const {castle, s} = besiege(Difficulty.normal);
    expect(strikes(s.think(8), castle)).toBe(true);
  });
});

describe('Hard keeps rice for winter', () => {
  function pauses(difficulty: DifficultyId, tick: number): boolean {
    const world = field(difficulty);
    world.tick = tick;
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    hq.stock[Good.rice] = 15;
    const brewery = put(world, B.sakeBrewery, 0, 40, 30);
    return orders(world, 6).some(
      c => c.kind === K.setPaused && c.buildingId === brewery.id && c.paused,
    );
  }

  it('brews no sake from summer to winter while rice is short of the aim', () => {
    expect(pauses(Difficulty.hard, minutes(18))).toBe(true);
    expect(pauses(Difficulty.hard, minutes(20))).toBe(true);
    // Winter wants half as much, and 15 is under 20; spring wants none.
    expect(pauses(Difficulty.hard, minutes(22))).toBe(true);
    expect(pauses(Difficulty.hard, minutes(16))).toBe(false);
  });

  it('leaves the brewery to Normal', () => {
    expect(pauses(Difficulty.normal, minutes(18))).toBe(false);
    expect(pauses(Difficulty.normal, minutes(20))).toBe(false);
  });
});

describe('a building whose door is full', () => {
  /** What the brain orders seat 0's building of this type, holding `goods`
   * at its door, paused or not, with logs to spare at the headquarters. */
  function order(
    type: BuildingTypeId,
    goods: Partial<Record<number, number>>,
    paused: boolean,
    logs = 0,
  ): boolean | undefined {
    const world = field(Difficulty.normal);
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    hq.stock = {[Good.log]: logs};
    const b = put(world, type, 0, 40, 30);
    b.outputs = {...goods};
    b.paused = paused;
    const c = orders(world, 6).find(
      o => o.kind === K.setPaused && o.buildingId === b.id,
    );
    return c?.kind === K.setPaused ? c.paused : undefined;
  }

  it('rests where production stops, and wakes at half', () => {
    // A kiln makes a charcoal and an ash a cycle: it stops at 7 of 8.
    const ash = (n: number) => ({[Good.charcoal]: 1, [Good.ash]: n - 1});
    expect(order(B.charcoalKiln, ash(6), false, 30)).toBeUndefined();
    expect(order(B.charcoalKiln, ash(7), false, 30)).toBe(true);
    // Paused, it stays so until the door is down to half.
    expect(order(B.charcoalKiln, ash(5), true, 30)).toBeUndefined();
    expect(order(B.charcoalKiln, ash(4), true, 30)).toBe(false);
  });

  it('leaves one that takes no inputs to work as soon as a cycle fits', () => {
    // Resting a woodcutter frees nothing; it stops on its own at 8.
    expect(order(B.woodcutter, {[Good.log]: 8}, false)).toBeUndefined();
  });
});

describe('Hard at its market', () => {
  /** Seat 0 (Hard) with a market, its headquarters holding these goods and
   * nothing else: no logs, so the next building of its plan waits for some.
   */
  function town(goods: Partial<Record<number, number>>): {
    world: World;
    market: Building;
  } {
    const world = field(Difficulty.hard);
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    hq.stock = {[Good.stone]: 40, ...goods};
    const market = put(world, B.market, 0, 40, 30);
    return {world, market};
  }

  function buys(commands: readonly SimCommand[], market: Building) {
    return commands
      .filter(c => c.kind === K.setMarketBuys && c.buildingId === market.id)
      .at(-1);
  }

  function sales(commands: readonly SimCommand[], market: Building) {
    return commands
      .filter(c => c.kind === K.setMarketSales && c.buildingId === market.id)
      .at(-1);
  }

  it('buys the logs its next building lacks, with coin to spare', () => {
    const {world, market} = town({[Good.coin]: 80});
    const order = buys(orders(world), market);
    expect(order?.kind === K.setMarketBuys && order.orders).toEqual([
      {good: Good.log, target: expect.any(Number)},
    ]);
  });

  it('keeps the coin it has for the harbour, and buys nothing', () => {
    const {world, market} = town({[Good.coin]: 10});
    expect(buys(orders(world), market)).toBeUndefined();
  });

  it('gives the order once, and not again while it stands', () => {
    const {world} = town({[Good.coin]: 80});
    const s = session(world);
    // Two beats: one think of the town (Hard thinks of it every other beat).
    const first = s.think(2).filter(c => c.kind === K.setMarketBuys);
    expect(first).toHaveLength(1);
    tickWorld(
      world,
      first.map(cmd => ({playerId: 0, cmd})),
    );
    expect(s.think(8).filter(c => c.kind === K.setMarketBuys)).toEqual([]);
  });

  // A seat that makes no muskets trades as its player has it trade: the
  // mission player sets its markets' sales, and the town leaves them be.
  it('leaves the trade of a market to a seat that makes no muskets', () => {
    const world = field(Difficulty.normal);
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    hq.stock = {[Good.stone]: 40, [Good.coin]: 80, [Good.fish]: 60};
    const market = put(world, B.market, 0, 40, 30);
    market.sales = [Good.log, Good.stone];
    expect(
      session(world)
        .think(10)
        .filter(c => c.kind === K.setMarketSales || c.kind === K.setMarketBuys),
    ).toEqual([]);
  });

  // Steel and horses are not open to it yet: the market would drop them, and
  // the same order would come every think.
  it('asks its market to sell nothing it may not trade yet', () => {
    const {world} = town({[Good.coin]: 10});
    expect(
      session(world)
        .think(10)
        .filter(c => c.kind === K.setMarketSales),
    ).toEqual([]);
  });

  it('buys past the logs a site already waits for', () => {
    const {world, market} = town({[Good.coin]: 80, [Good.log]: 5});
    // A site of its own wants those 5 and more: none of them are to spare.
    placeBuilding(world, B.fort, 0, 30, 44);
    const order = buys(orders(world), market);
    const log =
      order?.kind === K.setMarketBuys
        ? order.orders.find(o => o.good === Good.log)
        : undefined;
    expect(log?.target).toBeGreaterThan(5);
  });

  it("buys at one market only, the target being the whole seat's", () => {
    const {world, market} = town({[Good.coin]: 80});
    const other = put(world, B.market, 0, 46, 30);
    const out = orders(world);
    expect(buys(out, market)).toBeDefined();
    expect(buys(out, other)).toBeUndefined();
  });

  it('counts the coin its market has taken in to buy with', () => {
    const {world, market} = town({[Good.coin]: 30});
    market.inputs = {[Good.coin]: 12};
    expect(buys(orders(world), market)).toBeDefined();
  });

  it('sells fish it has over what it keeps to eat, and keeps the rest', () => {
    const many = town({[Good.fish]: 60});
    const sold = sales(orders(many.world), many.market);
    expect(sold?.kind === K.setMarketSales && sold.goods).toContain(Good.fish);
    const few = town({[Good.fish]: 10});
    const kept = sales(orders(few.world), few.market);
    expect(kept?.kind === K.setMarketSales && kept.goods).not.toContain(
      Good.fish,
    );
  });
});

describe('Hard builds the powder line', () => {
  const alone = (seed: number) =>
    createMatch({seed, seats: 1, mapSize: 80, difficulty: Difficulty.hard});

  /** What the only seat of a match has now. */
  function town(match: ReturnType<typeof alone>) {
    const own = [...match.world.buildings.values()].filter(
      b => b.owner === 0 && !b.dead,
    );
    return {
      policy: match.world.players[0]!.warriorPolicy,
      soldiers: [...match.world.units.values()].filter(
        u => u.owner === 0 && u.kind >= U.ashigaru,
      ).length,
      has: (type: BuildingTypeId): boolean => own.some(b => b.type === type),
      sulfur: own.reduce((n, b) => n + (b.stock[Good.sulfur] ?? 0), 0),
      // Fish it sells only when it has more than it keeps to eat.
      sells: own
        .find(b => b.type === B.market)
        ?.sales.filter(g => g !== Good.fish),
    };
  }

  it('has it all by minute 30 as warrior-farmers', () => {
    const match = alone(8);
    match.run(minutes(30));
    const {policy, has, sulfur, sells} = town(match);
    expect(policy).toBe(Policy.warriorFarmers);
    for (const type of [B.market, B.powderMill, B.harbour, B.castle]) {
      expect(has(type)).toBe(true);
    }
    // Quarries beside a sulfur vent: sulfur is in the store by now.
    expect(sulfur).toBeGreaterThan(0);
    // It sells what nothing uses, for the coin saltpetre costs.
    expect(sells).toEqual([Good.steel, Good.horse]);
  }, 600_000);

  // Before the soldiers its paddies can pay, the line costs a warrior class
  // more than it gives (Erik, 2026-12-23).
  it('waits with it for an army as a warrior class, and then has it all', () => {
    const match = alone(7);
    match.run(minutes(22));
    const before = town(match);
    expect(before.policy).toBe(Policy.warriorClass);
    expect(before.soldiers).toBeLessThan(14);
    expect(before.has(B.powderMill)).toBe(false);
    expect(before.has(B.harbour)).toBe(false);
    // The town itself waits for nobody.
    expect(before.has(B.market)).toBe(true);
    expect(before.has(B.castle)).toBe(true);

    match.run(minutes(18));
    const after = town(match);
    for (const type of [B.powderMill, B.harbour, B.teaPlantation]) {
      expect(after.has(type)).toBe(true);
    }
    expect(after.sulfur).toBeGreaterThan(0);
    // Its steel and horses are for its samurai.
    expect(after.sells).toEqual([]);
  }, 600_000);
});

describe('a vassal at every difficulty', () => {
  for (const difficulty of [
    Difficulty.easy,
    Difficulty.normal,
    Difficulty.hard,
  ]) {
    it(`sends nobody out, whatever it could take (difficulty ${difficulty})`, () => {
      const world = field(difficulty);
      world.players[1]!.warriorPolicy = Policy.warriorFarmers;
      const tower = seenRival(world, B.watchtower);
      seenRival(world, B.castle, 50, 40);
      muster(world, 0, 34, 36, 40);
      muster(world, 0, 34, 42, 8, U.musketeer);
      world.players[0]!.lord = 1;
      world.tick = minutes(40) + minutes(4);
      const out = orders(world);
      expect(strikes(out, tower)).toBe(false);
      expect(out.some(c => c.kind === K.attackMove)).toBe(false);
      expect(out.some(c => c.kind === K.useAbility)).toBe(false);
    });

    it(`takes its lord at its town for no threat (difficulty ${difficulty})`, () => {
      const world = field(difficulty);
      muster(world, 0, 30, 36, 6, U.musketeer);
      muster(world, 1, 38, 31, 2);
      world.players[0]!.lord = 1;
      const out = orders(world);
      expect(out.some(c => c.kind === K.attackMove)).toBe(false);
      expect(out.some(c => c.kind === K.useAbility)).toBe(false);
    });
  }
});
