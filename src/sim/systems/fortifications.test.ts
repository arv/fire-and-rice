/** The player's orders in and out of military buildings, healing, muskets on
 * the walls, and sieges. */
import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../commands.ts';
import {
  CASTLE_RICE_TICKS,
  GARRISON_POWDER_STOCK,
  SIEGE_RADIUS,
  SIEGE_WEAR_PER_SECOND,
  SPEAR_WALL_ARMOUR,
} from '../defs/combat.ts';
import {STONE_WALLS_HP} from '../defs/upgrades.ts';
import {footprintOf} from '../footprint.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import type {
  BuildingTypeId as Building_,
  UnitTypeId as Kind,
} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as UpgradeId from '../ids/upgradeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  isDead,
  placeBuilding,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {hurtUnit} from './damage.ts';
import {enterGarrison, unmanned} from './garrisons.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';

const {ashigaru, samurai, musketeer, settler} = UnitTypeId;
const O = playMin(blankMap(64));

function man(
  world: World,
  x: number,
  y: number,
  kind: Kind = ashigaru,
  owner = 0,
): Unit {
  return spawnUnit(world, kind, owner, O + x + 0.5, O + y + 0.5);
}

function house(
  world: World,
  type: Building_,
  x: number,
  y: number,
  owner = 0,
): Building {
  return placeBuilding(world, type, owner, O + x, O + y, {built: true});
}

function order(world: World, cmd: SimCommand, playerId = 0): void {
  tickWorld(world, [{playerId, cmd}]);
}

const send = (units: Unit[], b: Building): SimCommand => ({
  kind: K.garrison,
  unitIds: units.map(u => u.id),
  buildingId: b.id,
});

const insideOf = (units: Unit[]): number => units.filter(u => u.inside).length;

/** A watchtower with these walked into it. */
function manned(world: World, kinds: Kind[]) {
  const tower = house(world, BuildingTypeId.watchtower, 20, 10);
  const units = kinds.map((k, i) => man(world, 16, 9 + i, k));
  order(world, send(units, tower));
  run(world, 20 * 8);
  return {tower, units};
}

describe('going inside', () => {
  it('walks them in, as many as there is room for', () => {
    const world = bareWorld();
    const {tower, units} = manned(world, [ashigaru, ashigaru, ashigaru]);
    expect(insideOf(units)).toBe(2);
    expect(units.filter(u => u.inside).every(u => u.homeId === tower.id)).toBe(
      true,
    );
    expect(units.find(u => !u.inside)!.order).toBe(Order.none);
  });

  it('is for soldiers, and for your own finished buildings', () => {
    const world = bareWorld(2);
    const theirs = house(world, BuildingTypeId.fort, 30, 10, 1);
    const site = placeBuilding(world, BuildingTypeId.fort, 0, O + 20, O + 20);
    const soldier = man(world, 10, 10);
    order(world, send([soldier], theirs));
    order(world, send([soldier], site));
    expect(soldier.order).toBe(Order.none);
    const fort = house(world, BuildingTypeId.fort, 12, 14);
    const carrier = man(world, 10, 14, settler);
    order(world, send([carrier], fort));
    run(world, 100);
    expect(carrier.inside).toBe(false);
  });

  it('is called off by another order', () => {
    const world = bareWorld();
    const tower = house(world, BuildingTypeId.watchtower, 30, 10);
    const u = man(world, 10, 10);
    order(world, send([u], tower));
    order(world, {
      kind: K.moveUnits,
      unitIds: [u.id],
      x: O + 10,
      y: O + 20,
      queue: false,
    });
    run(world, 20 * 20);
    expect(u.inside).toBe(false);
  });

  it('heals them', () => {
    const world = bareWorld();
    const {units} = manned(world, [ashigaru]);
    units[0]!.hp = 50;
    run(world, 100);
    expect(units[0]!.hp).toBe(60);
  });
});

describe('places', () => {
  it('are held for those the player is sending in', () => {
    const world = bareWorld();
    const tower = house(world, BuildingTypeId.watchtower, 30, 10);
    const sent = [man(world, 10, 10), man(world, 10, 11)];
    order(world, send(sent, tower));
    // Idle and never ordered, right beside it: with both places spoken
    // for, neither goes to fill one, and no more are wanted.
    const idle = [man(world, 28, 12), man(world, 28, 13)];
    expect(unmanned(world, 0)).toBe(0);
    run(world, 20 * 3);
    expect(idle.every(u => u.path.length === 0)).toBe(true);
    run(world, 20 * 20);
    expect(sent.every(u => u.inside)).toBe(true);
  });
});

describe('coming out', () => {
  it('can empty a building', () => {
    const world = bareWorld();
    const {tower, units} = manned(world, [ashigaru, ashigaru]);
    order(world, {kind: K.ungarrison, buildingId: tower.id, count: 1});
    expect(insideOf(units)).toBe(1);
    order(world, {kind: K.ungarrison, buildingId: tower.id, count: 16});
    expect(insideOf(units)).toBe(0);
    // They stay out until told to go back.
    run(world, 20 * 10);
    expect(insideOf(units)).toBe(0);
  });

  it('can empty every building of the seat’s at once', () => {
    const world = bareWorld(2);
    const garrisoned = (b: Building, owner: number, n: number): Unit[] =>
      Array.from({length: n}, (_, i) => {
        const u = man(world, 5 + i, 30 + owner, ashigaru, owner);
        enterGarrison(world, u, b);
        return u;
      });
    const mine = [
      ...garrisoned(house(world, BuildingTypeId.watchtower, 10, 10), 0, 2),
      ...garrisoned(house(world, BuildingTypeId.watchtower, 30, 10), 0, 1),
    ];
    const theirs = garrisoned(
      house(world, BuildingTypeId.watchtower, 10, 30, 1),
      1,
      2,
    );
    order(world, {kind: K.ungarrisonAll});
    expect(insideOf(mine)).toBe(0);
    expect(insideOf(theirs)).toBe(2);
    // The two of one tower stand on tiles of their own by its door.
    const tiles = mine.map(u => `${Math.floor(u.x)},${Math.floor(u.y)}`);
    expect(new Set(tiles).size).toBe(mine.length);
    // Another seat's order empties only its own.
    order(world, {kind: K.ungarrisonAll}, 1);
    expect(insideOf(theirs)).toBe(0);
    // They stay out until told to go back.
    run(world, 20 * 10);
    expect(insideOf([...mine, ...theirs])).toBe(0);
  });

  it('puts everyone out when the building goes', () => {
    const world = bareWorld();
    const {tower, units} = manned(world, [ashigaru, ashigaru]);
    destroyBuilding(world, tower);
    tickWorld(world, []);
    expect(insideOf(units)).toBe(0);
    const {size, blocked} = world.map;
    for (const u of units) {
      expect(isDead(u)).toBe(false);
      expect(blocked[Math.floor(u.y) * size + Math.floor(u.x)]).toBe(0);
    }
  });
});

describe('muskets on the walls', () => {
  it('reach two tiles further than in the open', () => {
    const world = bareWorld(2);
    const {units} = manned(world, [musketeer]);
    units[0]!.ammo = 3;
    // Seven and a half tiles from the tower's wall.
    const {side} = footprintOf(world.buildings.get(units[0]!.homeId)!);
    const foe = man(world, 20 + side + 7, 10, samurai, 1);
    tickWorld(world, [
      {playerId: 1, cmd: {kind: K.holdPosition, unitIds: [foe.id]}},
    ]);
    run(world, 20 * 30);
    expect(units[0]!.ammo).toBe(0);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
});

describe('a castle', () => {
  /** Paused, so that it spends no rice on new settlers (population.ts):
   * what it eats here is the siege's. A pause also stops deliveries, so
   * these castles have only the rice they are given. */
  function castle(world: World): Building {
    const c = house(world, BuildingTypeId.castle, 20, 20);
    c.paused = true;
    return c;
  }

  it('mends itself while it has rice, eating one a minute', () => {
    const world = bareWorld();
    const c = castle(world);
    c.inputs = {[GoodId.rice]: 3};
    c.hp -= 100;
    run(world, 20 * 20);
    expect(c.hp).toBeGreaterThan(c.maxHp - 100);
    expect(c.inputs[GoodId.rice]).toBe(2);
  });

  it('eats nothing while it is whole and unthreatened', () => {
    const world = bareWorld();
    const c = castle(world);
    c.inputs = {[GoodId.rice]: 3};
    run(world, CASTLE_RICE_TICKS * 2);
    expect(c.inputs[GoodId.rice]).toBe(3);
    expect(c.hp).toBe(c.maxHp);
  });

  it('does not mend or heal its garrison without rice', () => {
    const world = bareWorld();
    const c = castle(world);
    const u = man(world, 16, 21);
    order(world, send([u], c));
    run(world, 20 * 8);
    u.hp = 50;
    c.hp -= 100;
    run(world, 100);
    expect(u.hp).toBe(50);
    expect(c.hp).toBe(c.maxHp - 100);
  });

  it('wears down when besieged without rice', () => {
    const world = bareWorld(2);
    const c = castle(world);
    // An enemy near enough to besiege it, holding so it strikes nothing.
    const foe = man(world, 30, 21, ashigaru, 1);
    tickWorld(world, [
      {playerId: 1, cmd: {kind: K.holdPosition, unitIds: [foe.id]}},
    ]);
    run(world, 20 * 10);
    const worn = c.maxHp - c.hp;
    expect(worn).toBeGreaterThanOrEqual(SIEGE_WEAR_PER_SECOND * 9);
    expect(worn).toBeLessThanOrEqual(SIEGE_WEAR_PER_SECOND * 11);
  });

  it('holds out while rice lasts, and falls without', () => {
    const world = bareWorld(2);
    const c = castle(world);
    c.inputs = {[GoodId.rice]: 1};
    const foe = man(world, 30, 21, ashigaru, 1);
    tickWorld(world, [
      {playerId: 1, cmd: {kind: K.holdPosition, unitIds: [foe.id]}},
    ]);
    run(world, CASTLE_RICE_TICKS - 40);
    expect(c.hp).toBe(c.maxHp);
    run(world, (c.maxHp / SIEGE_WEAR_PER_SECOND) * 20 + 100);
    expect(world.buildings.has(c.id)).toBe(false);
  });
});

describe('the goods ledger', () => {
  it('has the rice a castle eats and the powder a musketeer loads', () => {
    const world = bareWorld();
    const c = house(world, BuildingTypeId.castle, 20, 20);
    c.paused = true;
    c.inputs = {[GoodId.rice]: 3, [GoodId.gunpowder]: 5};
    c.hp -= 100;
    const gunner = man(world, 18, 21, musketeer);
    const mark = markLedger(world);
    run(world, 20 * 5);
    expect(c.inputs[GoodId.rice]).toBe(2);
    expect(gunner.ammo).toBe(3);
    expect(checkLedger(world, mark)).toEqual([]);
  });
});

describe('supplies', () => {
  it('carries powder from the stores to a garrison building', () => {
    const world = bareWorld();
    const hq = house(world, BuildingTypeId.headquarters, 8, 20);
    hq.stock = {[GoodId.gunpowder]: 10};
    const fort = house(world, BuildingTypeId.fort, 18, 20);
    for (let i = 0; i < 4; i++) man(world, 12, 25 + i, settler);
    run(world, 20 * 120);
    expect(fort.inputs[GoodId.gunpowder]).toBe(GARRISON_POWDER_STOCK);
  });
});

describe('stone walls', () => {
  function castle(world: World, walls = true): Building {
    const b = house(world, BuildingTypeId.castle, 20, 10);
    if (walls) b.upgrades = [UpgradeId.stoneWalls];
    return b;
  }

  /** What a blow of 25 takes off a soldier. */
  function lost(world: World, unit: Unit): number {
    const before = unit.hp;
    hurtUnit(world, unit, 25, 1);
    return before - unit.hp;
  }

  it('make a quarter more of a defender’s health, near the walls', () => {
    const world = bareWorld(2);
    const b = castle(world);
    const edge = 20 + footprintOf(b).side;
    const near = man(world, edge + SIEGE_RADIUS - 1, 11);
    const far = man(world, edge + SIEGE_RADIUS + 1, 11);
    const enemy = man(world, edge + 1, 11, ashigaru, 1);
    const carrier = man(world, edge + 1, 12, settler);
    expect(lost(world, near)).toBe(25 / STONE_WALLS_HP);
    expect(lost(world, far)).toBe(25);
    expect(lost(world, enemy)).toBe(25);
    expect(lost(world, carrier)).toBe(25);
    // Nothing of his own changes, so there is nothing to give back.
    expect(near.maxHp).toBe(far.maxHp);
  });

  it('go with the garrison coming out, and with whoever joins it', () => {
    const world = bareWorld();
    const b = castle(world);
    const units = [0, 1, 2].map(i => man(world, 16, 9 + i));
    order(world, send(units, b));
    run(world, 20 * 8);
    expect(insideOf(units)).toBe(3);
    order(world, {kind: K.ungarrison, buildingId: b.id, count: 2});
    const out = units.filter(u => !u.inside);
    expect(out).toHaveLength(2);
    for (const u of out) expect(lost(world, u)).toBe(25 / STONE_WALLS_HP);
  });

  it('do nothing until built, and nothing once the castle has fallen', () => {
    const world = bareWorld();
    const b = castle(world, false);
    const unit = man(world, 18, 11);
    expect(lost(world, unit)).toBe(25);
    b.upgrade = UpgradeId.stoneWalls;
    expect(lost(world, unit)).toBe(25);
    b.upgrade = 0;
    b.upgrades = [UpgradeId.stoneWalls];
    expect(lost(world, unit)).toBe(25 / STONE_WALLS_HP);
    destroyBuilding(world, b);
    expect(lost(world, unit)).toBe(25);
  });

  it('add to a spear wall', () => {
    const world = bareWorld();
    castle(world);
    const unit = man(world, 18, 11);
    unit.abilityOn = true;
    expect(lost(world, unit)).toBeCloseTo(
      25 / (1 + SPEAR_WALL_ARMOUR) / STONE_WALLS_HP,
    );
  });
});
