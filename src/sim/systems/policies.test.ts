/** The two policies and the castle town (hand-off sections 6 and 8). */
import {describe, expect, it} from 'vitest';
import {auraOn} from '../auras.ts';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {buildCommand, village, type Village} from '../debug/scenario.ts';
import {goodCount} from '../defs/goods.ts';
import {SALE_TICKS} from '../defs/market.ts';
import {FARMER_SAMURAI_CAP, STIPEND_SHARES} from '../defs/policies.ts';
import {PADDY_LOADS, SEASON_TICKS} from '../defs/seasons.ts';
import {minutes, seconds} from '../defs/time.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import {hashWorld} from '../hash.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  PolicyId as Policy,
  UnitTypeId as UnitType,
} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {salePrice} from '../market.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  placeBuilding,
  spawnUnit,
  type Building,
  type PlayerState,
  type Unit,
  type World,
} from '../world.ts';
import {attackFactor} from './damage.ts';
import {enterGarrison, garrisonOf, unmanned} from './garrisons.ts';
import {awayByBuilding} from './harvestLeave.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {pacedTicks} from './pace.ts';
import {samuraiOf} from './soldiers.ts';
import {takeUpPost} from './staffing.ts';
import {stipendOwed, stipendSlice} from './stipendArrears.ts';
import {getSlice} from './system.ts';

const MINUTE = minutes(1);

type ArmyPolicy = PlayerState['warriorPolicy'];

function order(world: World, playerId: number, ...cmds: SimCommand[]): void {
  tickWorld(
    world,
    cmds.map(cmd => ({playerId, cmd})),
  );
}

function choose(world: World, policy: Policy, playerId = 0): void {
  order(world, playerId, {kind: K.choosePolicy, policy});
}

function policiesOf(world: World, seat = 0): number[] {
  const p = world.players[seat]!;
  return [p.economyPolicy, p.warriorPolicy];
}

function built(
  v: Village,
  type: BuildingType,
  dx: number,
  dy: number,
): Building {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built: true,
  });
}

/** A settler at the door of a building, holding its post. */
function man(world: World, b: Building): Unit {
  const door = doorTile(footprintOf(b), b.facing);
  const unit = spawnUnit(
    world,
    UnitTypeId.settler,
    b.owner,
    door.x + 0.5,
    door.y + 0.5,
  );
  takeUpPost(world, unit, b);
  return unit;
}

/** `count` soldiers inside a building. */
function garrison(
  world: World,
  b: Building,
  count: number,
  kind: UnitType = UnitTypeId.ashigaru,
): Unit[] {
  const door = doorTile(footprintOf(b), b.facing);
  return Array.from({length: count}, () => {
    const unit = spawnUnit(world, kind, b.owner, door.x + 0.5, door.y + 0.5);
    enterGarrison(world, unit, b);
    return unit;
  });
}

/** A village that has reached tier II and recruits nobody. */
function domain(settlers = 0): Village {
  const v = village(settlers);
  delete v.hq.stock[GoodId.rice];
  v.world.players[0]!.tier = Tier.domain;
  return v;
}

/** Tick up to and through the start of a season (1 = summer). */
function toSeason(world: World, seasonsFromStart: number): void {
  world.tick = seasonsFromStart * SEASON_TICKS - 1;
  run(world, 2);
}

describe('choosing a policy', () => {
  it('opens at tier II and not before', () => {
    const v = village();
    choose(v.world, PolicyId.guilds);
    expect(policiesOf(v.world)).toEqual([0, 0]);
    v.world.players[0]!.tier = Tier.domain;
    choose(v.world, PolicyId.guilds);
    choose(v.world, PolicyId.warriorClass);
    expect(policiesOf(v.world)).toEqual([
      PolicyId.guilds,
      PolicyId.warriorClass,
    ]);
  });

  it('cannot be undone', () => {
    const v = domain();
    choose(v.world, PolicyId.freeMarkets);
    choose(v.world, PolicyId.warriorFarmers);
    choose(v.world, PolicyId.guilds);
    choose(v.world, PolicyId.warriorClass);
    expect(policiesOf(v.world)).toEqual([
      PolicyId.freeMarkets,
      PolicyId.warriorFarmers,
    ]);
  });

  it('is each seat’s own', () => {
    const world = bareWorld(2);
    for (const p of world.players) p.tier = Tier.domain;
    choose(world, PolicyId.guilds, 1);
    expect(policiesOf(world, 0)).toEqual([0, 0]);
    expect(policiesOf(world, 1)).toEqual([PolicyId.guilds, 0]);
  });
});

describe('guilds and free markets', () => {
  it('price goods their own ways', () => {
    const cut = {[GoodId.sake]: 0.5};
    expect(salePrice(GoodId.sake, {}, PolicyId.guilds)).toBeCloseTo(6 * 1.3);
    expect(salePrice(GoodId.rice, {}, PolicyId.guilds)).toBe(2);
    expect(salePrice(GoodId.rice, {}, PolicyId.freeMarkets)).toBe(3);
    expect(salePrice(GoodId.sake, cut, PolicyId.freeMarkets)).toBeCloseTo(4.5);
  });

  it('halve what shrines and temples give a free market', () => {
    const v = domain();
    const temple = built(v, BuildingTypeId.temple, 8, 0);
    const kiln = built(v, BuildingTypeId.charcoalKiln, 8, 4);
    expect(auraOn(kiln, [temple], PolicyId.guilds).bonus).toBeCloseTo(0.2);
    expect(auraOn(kiln, [temple], PolicyId.freeMarkets).bonus).toBeCloseTo(0.1);
    expect(pacedTicks(v.world, kiln, [temple], 1320)).toBe(1100);
    v.world.players[0]!.economyPolicy = PolicyId.freeMarkets;
    expect(pacedTicks(v.world, kiln, [temple], 1320)).toBe(1200);
  });
});

/** An army in a world with nothing but a granary to pay it from. */
function paymaster(rice: number): {world: World; granary: Building} {
  const world = bareWorld(1);
  const granary = placeBuilding(world, BuildingTypeId.granary, 0, 30, 30, {
    built: true,
  });
  if (rice > 0) granary.stock[GoodId.rice] = rice;
  return {world, granary};
}

function army(world: World, kind: UnitType, count: number): void {
  for (let i = 0; i < count; i++) spawnUnit(world, kind, 0, 36.5 + i, 36.5);
}

describe('stipends', () => {
  it('cost a warrior class 1 rice per 2 minutes a soldier', () => {
    const {world, granary} = paymaster(20);
    world.players[0]!.warriorPolicy = PolicyId.warriorClass;
    army(world, UnitTypeId.ashigaru, 2);
    army(world, UnitTypeId.musketeer, 1);
    const mark = markLedger(world);
    run(world, 4 * MINUTE);
    expect(goodCount(granary.stock, GoodId.rice)).toBe(14);
    expect(stipendOwed(world, 0)).toBe(0);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('are nothing to warrior-farmers, or before the choice', () => {
    for (const policy of [PolicyId.warriorFarmers, 0] as const) {
      const {world, granary} = paymaster(20);
      world.players[0]!.warriorPolicy = policy;
      army(world, UnitTypeId.ashigaru, 4);
      army(world, UnitTypeId.musketeer, 4);
      run(world, 8 * MINUTE);
      expect(goodCount(granary.stock, GoodId.rice)).toBe(20);
    }
  });

  it('take 1 rice per minute a samurai under either policy', () => {
    for (const policy of [PolicyId.warriorFarmers, PolicyId.warriorClass]) {
      const {world, granary} = paymaster(20);
      world.players[0]!.warriorPolicy = policy;
      army(world, UnitTypeId.samurai, 2);
      run(world, 4 * MINUTE);
      expect(goodCount(granary.stock, GoodId.rice)).toBe(12);
    }
  });

  it('stay owed without rice, and are paid when it comes', () => {
    const {world, granary} = paymaster(0);
    world.players[0]!.warriorPolicy = PolicyId.warriorClass;
    army(world, UnitTypeId.ashigaru, 2);
    run(world, 6 * MINUTE);
    expect(stipendOwed(world, 0)).toBe(6);
    granary.stock[GoodId.rice] = 8;
    run(world, 1);
    expect(stipendOwed(world, 0)).toBe(0);
    expect(goodCount(granary.stock, GoodId.rice)).toBe(2);
  });
});

describe('an unpaid army', () => {
  /** A warrior class owed `rice`, with nothing to pay it from unless the
   * test gives it some. */
  function owed(world: World, rice: number): void {
    getSlice(world, stipendSlice).set(0, rice * STIPEND_SHARES);
  }

  it('deals 25% less damage, until it is paid', () => {
    const {world, granary} = paymaster(0);
    const soldier = spawnUnit(world, UnitTypeId.ashigaru, 0, 36.5, 36.5);
    soldier.rank = 2;
    expect(attackFactor(world, soldier)).toBeCloseTo(1.3);
    owed(world, 1);
    expect(attackFactor(world, soldier)).toBeCloseTo(1.3 * 0.75);
    granary.stock[GoodId.rice] = 1;
    run(world, 1);
    expect(attackFactor(world, soldier)).toBeCloseTo(1.3);
  });

  it('is only the owing seat’s trouble', () => {
    const world = bareWorld(2);
    owed(world, 1);
    const other = spawnUnit(world, UnitTypeId.ashigaru, 1, 36.5, 36.5);
    expect(attackFactor(world, other)).toBe(1);
  });

  it('strikes the weaker for it', () => {
    /** What the first blow between two spearmen takes off the second. */
    const blow = (unpaid: boolean): number => {
      const world = bareWorld(2);
      const mine = spawnUnit(world, UnitTypeId.ashigaru, 0, 36.5, 36.5);
      const foe = spawnUnit(world, UnitTypeId.ashigaru, 1, 37.5, 36.5);
      if (unpaid) owed(world, 1);
      order(world, 0, {
        kind: K.attackTarget,
        unitIds: [mine.id],
        targetId: foe.id,
      });
      for (let t = 0; t < 100 && foe.hp === foe.maxHp; t++) run(world, 1);
      return foe.maxHp - foe.hp;
    };
    expect(blow(true)).toBeCloseTo(blow(false) * 0.75);
    expect(blow(false)).toBeGreaterThan(0);
  });

  it('does not heal in a watchtower or a castle, which keeps its rice', () => {
    const v = domain();
    delete v.hq.stock[GoodId.rice];
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    const castle = built(v, BuildingTypeId.castle, 8, 5);
    castle.inputs = {[GoodId.rice]: 2};
    // Or it would spend the rice on new settlers.
    castle.paused = true;
    const hurt = [
      ...garrison(v.world, tower, 1),
      ...garrison(v.world, castle, 1),
    ];
    for (const u of hurt) u.hp = 50;
    owed(v.world, 1);
    run(v.world, MINUTE);
    expect(hurt.map(u => u.hp)).toEqual([50, 50]);
    expect(goodCount(castle.inputs, GoodId.rice)).toBe(2);
    owed(v.world, 0);
    run(v.world, seconds(5));
    for (const u of hurt) expect(u.hp).toBeGreaterThan(50);
  });

  it('gains no rank from sake until it is paid', () => {
    const v = domain();
    delete v.hq.stock[GoodId.rice];
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    const [soldier] = garrison(v.world, tower, 1);
    tower.inputs = {[GoodId.sake]: 1};
    owed(v.world, 1);
    run(v.world, seconds(5));
    expect(soldier!.rank).toBe(0);
    expect(goodCount(tower.inputs, GoodId.sake)).toBe(1);
    owed(v.world, 0);
    run(v.world, 1);
    expect(soldier!.rank).toBe(1);
  });
});

describe('the warrior-farmers’ paddy bonus', () => {
  /** The loads sown in a paddy with a watchtower `gap` tiles east of it
   * holding some ashigaru. */
  function sown(
    ashigaru: number,
    options: {gap?: number; policy?: ArmyPolicy; fort?: boolean} = {},
  ): number {
    const {gap = 3, policy = PolicyId.warriorFarmers, fort = false} = options;
    const v = domain();
    v.world.players[0]!.warriorPolicy = policy;
    const paddy = built(v, BuildingTypeId.ricePaddy, 6, 0);
    const tower = built(
      v,
      fort ? BuildingTypeId.fort : BuildingTypeId.watchtower,
      7 + gap,
      0,
    );
    garrison(v.world, tower, ashigaru);
    man(v.world, paddy);
    run(v.world, seconds(30));
    return paddy.cropLoads;
  }

  it('adds 5% for each ashigaru, up to 25%', () => {
    expect(sown(0)).toBe(PADDY_LOADS);
    expect(sown(2)).toBe(Math.round(PADDY_LOADS * 1.1));
    expect(sown(5, {fort: true})).toBe(PADDY_LOADS * 1.25);
    expect(sown(8, {fort: true})).toBe(PADDY_LOADS * 1.25);
  });

  it('reaches as far as the building’s radius', () => {
    expect(sown(2, {gap: 6})).toBeGreaterThan(PADDY_LOADS);
    expect(sown(2, {gap: 7})).toBe(PADDY_LOADS);
    expect(sown(2, {gap: 9, fort: true})).toBeGreaterThan(PADDY_LOADS);
  });

  it('is the farmers’ alone', () => {
    expect(sown(2, {policy: PolicyId.warriorClass})).toBe(PADDY_LOADS);
  });
});

describe('autumn', () => {
  function garrisons(policy: ArmyPolicy) {
    const v = domain();
    v.world.players[0]!.warriorPolicy = policy;
    const tower = built(v, BuildingTypeId.watchtower, 8, 0);
    const fort = built(v, BuildingTypeId.fort, 8, 5);
    garrison(v.world, tower, 1);
    garrison(v.world, fort, 4);
    garrison(v.world, fort, 1, UnitTypeId.musketeer);
    return {v, tower, fort};
  }
  const held = (world: World, b: Building): number =>
    garrisonOf(world, b).length;

  it('takes half the farmer ashigaru in each building, rounded down', () => {
    const {v, tower, fort} = garrisons(PolicyId.warriorFarmers);
    toSeason(v.world, 2);
    expect(held(v.world, tower)).toBe(1);
    expect(held(v.world, fort)).toBe(3);
    expect(awayByBuilding(v.world).get(fort.id)).toBe(2);
    // Their places are held, for nobody else to be armed or posted into.
    expect(unmanned(v.world, 0)).toBe(1);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });

  it('keeps them off the map and out of reach until winter', () => {
    const {v, fort} = garrisons(PolicyId.warriorFarmers);
    toSeason(v.world, 2);
    const away = [...v.world.units.values()].filter(
      u => u.inside && u.homeId === -1,
    );
    expect(away).toHaveLength(2);
    order(v.world, 0, {
      kind: K.moveUnits,
      unitIds: away.map(u => u.id),
      x: v.at.x,
      y: v.at.y + 8,
      queue: false,
    });
    run(v.world, SEASON_TICKS - 10);
    expect(away.every(u => u.inside && u.homeId === -1)).toBe(true);
    toSeason(v.world, 3);
    expect(held(v.world, fort)).toBe(5);
    expect(awayByBuilding(v.world).size).toBe(0);
  });

  it('leaves a warrior class its full garrisons', () => {
    const {v, fort} = garrisons(PolicyId.warriorClass);
    toSeason(v.world, 2);
    expect(held(v.world, fort)).toBe(5);
  });

  it('brings back to open ground those whose building is gone', () => {
    const {v, fort} = garrisons(PolicyId.warriorFarmers);
    toSeason(v.world, 2);
    destroyBuilding(v.world, fort);
    run(v.world, 1);
    toSeason(v.world, 3);
    const soldiers = [...v.world.units.values()].filter(
      u => u.kind === UnitTypeId.ashigaru,
    );
    expect(soldiers.filter(u => u.inside && u.homeId === -1)).toEqual([]);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });

  it('survives a save in the middle of it', () => {
    const {v} = garrisons(PolicyId.warriorFarmers);
    toSeason(v.world, 2);
    const loaded = deserializeWorld(serializeWorld(v.world));
    toSeason(v.world, 3);
    toSeason(loaded, 3);
    expect(hashWorld(loaded)).toBe(hashWorld(v.world));
  });
});

describe('the samurai cap', () => {
  const arm = (b: Building): SimCommand => ({
    kind: K.assembleSoldier,
    buildingId: b.id,
    unit: UnitTypeId.samurai,
  });
  const many = (b: Building, n: number): SimCommand[] =>
    Array.from({length: n}, () => arm(b));

  it('counts the living and the ordered', () => {
    const v = domain();
    choose(v.world, PolicyId.warriorFarmers);
    spawnUnit(v.world, UnitTypeId.samurai, 0, v.at.x + 1.5, v.at.y + 8.5);
    order(v.world, 0, ...many(v.hq, 8));
    expect(v.hq.training).toHaveLength(FARMER_SAMURAI_CAP - 1);
    expect(samuraiOf(v.world, 0)).toBe(FARMER_SAMURAI_CAP);
  });

  it('leaves a warrior class free', () => {
    const v = domain();
    choose(v.world, PolicyId.warriorClass);
    order(v.world, 0, ...many(v.hq, 8));
    expect(v.hq.training).toHaveLength(8);
  });

  it('drops the orders past it when the farmers are chosen', () => {
    const v = domain();
    order(v.world, 0, ...many(v.hq, 8));
    choose(v.world, PolicyId.warriorFarmers);
    expect(v.hq.training).toHaveLength(FARMER_SAMURAI_CAP);
  });
});

describe('the castle town', () => {
  const towns = (world: World): Building[] =>
    [...world.buildings.values()].filter(
      b => b.type === BuildingTypeId.castleTown,
    );

  it('needs the warrior class', () => {
    for (const [policy, count] of [
      [0, 0],
      [PolicyId.warriorFarmers, 0],
      [PolicyId.warriorClass, 1],
    ] as const) {
      const v = domain();
      built(v, BuildingTypeId.castle, 8, 0);
      v.world.players[0]!.tier = Tier.province;
      v.world.players[0]!.warriorPolicy = policy;
      order(
        v.world,
        0,
        buildCommand(BuildingTypeId.castleTown, v.at.x + 10, v.at.y),
      );
      expect(towns(v.world), `policy ${policy}`).toHaveLength(count);
    }
  });

  function town(v: Village): Building {
    const b = built(v, BuildingTypeId.castleTown, 10, 0);
    man(v.world, b);
    return b;
  }

  it('earns 2 coin a minute while a merchant is there', () => {
    const v = domain(6);
    const b = town(v);
    const mark = markLedger(v.world);
    run(v.world, 3 * MINUTE + 2);
    const coin =
      goodCount(b.outputs, GoodId.coin) +
      goodCount(v.hq.stock, GoodId.coin) +
      [...v.world.units.values()].filter(u => u.carryGood === GoodId.coin)
        .length;
    expect(coin).toBe(6);
    expect(checkLedger(v.world, mark)).toEqual([]);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });

  it('earns nothing without one, or paused', () => {
    const v = domain();
    const empty = built(v, BuildingTypeId.castleTown, 10, 0);
    run(v.world, 2 * MINUTE);
    expect(goodCount(empty.outputs, GoodId.coin)).toBe(0);
    man(v.world, empty);
    empty.paused = true;
    run(v.world, 2 * MINUTE);
    expect(goodCount(empty.outputs, GoodId.coin)).toBe(0);
  });

  /** The coin a market makes of two sales of sword, near a town or far. */
  function takings(dx: number, withTown: boolean): number {
    const v = domain();
    // A sword is sold only by a seat that could forge one.
    built(v, BuildingTypeId.castle, -8, -10);
    v.world.players[0]!.tier = Tier.province;
    if (withTown) town(v);
    const market = built(v, BuildingTypeId.market, dx, 6);
    man(v.world, market);
    market.sales = [GoodId.sword];
    market.inputs = {[GoodId.sword]: 1};
    run(v.world, SALE_TICKS + 2);
    return goodCount(market.outputs, GoodId.coin);
  }

  it('raises by 25% what its owner’s markets within reach are paid', () => {
    expect(takings(10, false)).toBe(15);
    expect(takings(10, true)).toBe(18);
    expect(takings(-24, true)).toBe(15);
  });
});
