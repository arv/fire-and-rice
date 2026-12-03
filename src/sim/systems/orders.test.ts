/**
 * Orders: the Shift route, attack-move whole and half, patrol, hold, stop
 * and attack. Carried over from the old game's tests of the same.
 */
import {describe, expect, it} from 'vitest';
import type {SimCommand} from '../commands.ts';
import {RIDERS_REACH, SWORD_REACH} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import {hashWorld} from '../hash.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import type {UnitTypeId as Kind} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  isDead,
  placeBuilding,
  spawnUnit,
  type Unit,
  type World,
} from '../world.ts';
import {peekOrders, WAYPOINT_QUEUE_CAP} from './ordersState.ts';

const {ashigaru, samurai, musketeer, settler} = UnitTypeId;

/** Where the play square starts: coordinates here are counted from it. */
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

/** Give seat 0 these orders on one tick. */
function order(world: World, ...cmds: SimCommand[]): void {
  tickWorld(
    world,
    cmds.map(cmd => ({playerId: 0, cmd})),
  );
}

type Walk = {unitIds: number[]; x: number; y: number; queue: boolean};

function walk(units: Unit[], x: number, y: number, queue = false): Walk {
  return {unitIds: units.map(u => u.id), x: O + x, y: O + y, queue};
}

const move = (u: Unit[], x: number, y: number, queue = false): SimCommand => ({
  kind: K.moveUnits,
  ...walk(u, x, y, queue),
});
const attackMove = (
  u: Unit[],
  x: number,
  y: number,
  {queue = false, half = false} = {},
): SimCommand => ({kind: K.attackMove, ...walk(u, x, y, queue), half});
const patrol = (
  u: Unit[],
  x: number,
  y: number,
  queue = false,
): SimCommand => ({
  kind: K.patrol,
  ...walk(u, x, y, queue),
});
const hold = (...u: Unit[]): SimCommand => ({
  kind: K.holdPosition,
  unitIds: u.map(v => v.id),
});
const stop = (...u: Unit[]): SimCommand => ({
  kind: K.stopUnits,
  unitIds: u.map(v => v.id),
});

function until(world: World, done: () => boolean, guard = 20 * 90): boolean {
  for (let i = 0; i < guard && !done(); i++) tickWorld(world, []);
  return done();
}

const tile = (u: Unit): string =>
  `${Math.floor(u.x) - O},${Math.floor(u.y) - O}`;
const route = (world: World, u: Unit): string[] =>
  (peekOrders(world, u)?.queue ?? []).map(l => `${l.x - O},${l.y - O}`);
const stands = (u: Unit): boolean => u.order === Order.none;

/** The named spots a unit passes through, each once as it gets there. */
function visits(
  world: World,
  unit: Unit,
  spots: string[],
  ticks: number,
): string[] {
  const out: string[] = [];
  for (let i = 0; i <= ticks; i++) {
    const at = tile(unit);
    if (spots.includes(at) && out.at(-1) !== at) out.push(at);
    tickWorld(world, []);
  }
  return out;
}

describe('the Shift route', () => {
  it('walks the legs in the order given, then stands', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(
      world,
      move([u], 20, 10),
      move([u], 20, 20, true),
      move([u], 10, 20, true),
    );
    expect(route(world, u)).toEqual(['20,20', '10,20']);
    while (Math.floor(u.x) < O + 20) {
      expect(u.y).toBeCloseTo(O + 10.5, 3);
      tickWorld(world, []);
    }
    expect(until(world, () => stands(u))).toBe(true);
    expect(tile(u)).toBe('10,20');
    expect(route(world, u)).toEqual([]);
  });

  it('gives a queued order at once with nothing to wait behind', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(world, move([u], 20, 10, true));
    expect(u.order).toBe(Order.move);
    expect(route(world, u)).toEqual([]);
  });

  it('is dropped by a fresh order', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(world, move([u], 20, 10), move([u], 20, 20, true));
    run(world, 5);
    order(world, move([u], 10, 15));
    expect(route(world, u)).toEqual([]);
    until(world, () => stands(u));
    expect(tile(u)).toBe('10,15');
  });

  it('keeps the kind each leg was given', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(
      world,
      move([u], 12, 10),
      attackMove([u], 12, 20, {queue: true}),
      move([u], 20, 20, true),
    );
    expect(until(world, () => u.order === Order.attackMove)).toBe(true);
    expect(peekOrders(world, u)).toMatchObject({destX: O + 12, destY: O + 20});
    expect(until(world, () => u.order === Order.move)).toBe(true);
  });

  it('skips a leg that cannot be walked and goes on to the next', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(
      world,
      move([u], 12, 10),
      move([u], 40, 40, true),
      move([u], 10, 20, true),
    );
    // Wall off the queued spot before it comes due.
    const {size, blocked} = world.map;
    for (let y = 39; y <= 41; y++) {
      for (let x = 39; x <= 41; x++) {
        if (x !== 40 || y !== 40) blocked[(O + y) * size + O + x] = 1;
      }
    }
    expect(until(world, () => stands(u))).toBe(true);
    expect(tile(u)).toBe('10,20');
  });

  it('holds at most the cap', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    const cmds = [move([u], 20, 10)];
    for (let i = 0; i < WAYPOINT_QUEUE_CAP + 3; i++) {
      cmds.push(move([u], 12 + i, 20, true));
    }
    order(world, ...cmds);
    expect(route(world, u)).toHaveLength(WAYPOINT_QUEUE_CAP);
    expect(route(world, u).at(-1)).toBe(`${11 + WAYPOINT_QUEUE_CAP},20`);
  });

  it('deals the spread when a leg is queued, a tile each', () => {
    const world = bareWorld();
    const a = man(world, 10, 10);
    const b = man(world, 10, 11);
    order(world, move([a, b], 14, 11), move([a, b], 14, 30, true));
    expect(route(world, a)).not.toEqual(route(world, b));
    until(world, () => stands(a) && stands(b));
    expect(tile(a)).not.toBe(tile(b));
  });

  it('is given at once to a carrier on an errand', () => {
    const world = bareWorld();
    const u = man(world, 10, 10, settler);
    order(world, move([u], 20, 10, true));
    expect(u.order).toBe(Order.move);
  });

  it('is saved, and part of the hash', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(world, move([u], 20, 10), move([u], 20, 20, true));
    run(world, 5);
    const loaded = deserializeWorld(serializeWorld(world));
    expect(hashWorld(loaded)).toBe(hashWorld(world));
    peekOrders(world, u)!.queue.length = 0;
    expect(hashWorld(loaded)).not.toBe(hashWorld(world));
    const same = loaded.units.get(u.id)!;
    until(loaded, () => stands(same));
    expect(tile(same)).toBe('20,20');
  });
});

describe('attack-move', () => {
  it('fights what it meets, then walks on to where it was sent', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10, samurai);
    const foe = man(world, 20, 12, ashigaru, 1);
    order(world, attackMove([u], 40, 10));
    expect(until(world, () => isDead(foe))).toBe(true);
    expect(until(world, () => stands(u))).toBe(true);
    expect(tile(u)).toBe('40,10');
  });

  it('is not what a plain move does: it takes no target and no revenge', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10);
    const foe = man(world, 14, 10, ashigaru, 1);
    // Seat 1 holds, so the foe stays put and strikes as the mover passes.
    tickWorld(world, [{playerId: 1, cmd: hold(foe)}]);
    order(world, move([u], 30, 10));
    while (!stands(u)) {
      expect(u.targetId).toBe(-1);
      tickWorld(world, []);
    }
    expect(tile(u)).toBe('30,10');
    expect(foe.hp).toBe(foe.maxHp);
  });

  it('half: walks past in the first half and fights in the second', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10, samurai);
    // One to run past, and one near the far end.
    const early = man(world, 13, 13, settler, 1);
    const late = man(world, 36, 12, settler, 1);
    order(world, attackMove([u], 40, 10, {half: true}));
    const engageAt = peekOrders(world, u)!.engageIdx;
    expect(engageAt).toBe(15);
    while (u.pathIdx < engageAt) {
      expect(u.targetId).toBe(-1);
      tickWorld(world, []);
    }
    expect(until(world, () => isDead(late))).toBe(true);
    expect(isDead(early)).toBe(false);
  });

  it('marches a mixed squad at the slowest one’s pace', () => {
    const world = bareWorld();
    const horse = man(world, 10, 10, samurai);
    const foot = man(world, 10, 11, ashigaru);
    order(world, attackMove([horse, foot], 40, 10));
    run(world, 100);
    expect(Math.abs(horse.x - foot.x)).toBeLessThan(2);
    // A fresh order alone puts the horse at its own pace again.
    order(world, move([horse], 40, 20));
    expect(peekOrders(world, horse)!.pace).toBe(0);
  });

  it('leaves the squad’s pace behind when the march is over', () => {
    const world = bareWorld();
    const horse = man(world, 10, 10, samurai);
    const foot = man(world, 10, 11, ashigaru);
    order(world, move([horse, foot], 16, 10));
    expect(peekOrders(world, horse)!.pace).toBe(1);
    until(world, () => stands(horse) && stands(foot));
    expect(peekOrders(world, horse)!.pace).toBe(0);
  });

  it('arrives with the spears in front and the guns behind', () => {
    const world = bareWorld();
    const squad = [
      man(world, 10, 10, musketeer),
      man(world, 10, 11, musketeer),
      man(world, 10, 12, ashigaru),
      man(world, 10, 13, ashigaru),
    ];
    order(world, move(squad, 30, 11));
    until(world, () => squad.every(stands));
    const xs = (kind: Kind): number[] =>
      squad.filter(u => u.kind === kind).map(u => u.x);
    expect(Math.min(...xs(ashigaru))).toBeGreaterThanOrEqual(
      Math.max(...xs(musketeer)),
    );
  });
});

describe('patrol', () => {
  it('walks there and back, and there again, without end', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(world, patrol([u], 20, 10));
    expect(u.order).toBe(Order.patrol);
    expect(route(world, u)).toEqual(['10,10', '20,10']);
    expect(visits(world, u, ['10,10', '20,10'], 20 * 60).slice(0, 5)).toEqual([
      '10,10',
      '20,10',
      '10,10',
      '20,10',
      '10,10',
    ]);
    expect(u.order).toBe(Order.patrol);
  });

  it('adds spots with Shift, in the order given, home last', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(world, patrol([u], 20, 10));
    order(world, patrol([u], 20, 20, true));
    order(world, patrol([u], 10, 20, true));
    const spots = ['20,10', '20,20', '10,20', '10,10'];
    // It starts on home, where it stood when the patrol began.
    expect(visits(world, u, spots, 20 * 90).slice(0, 6)).toEqual([
      '10,10',
      ...spots,
      '20,10',
    ]);
  });

  it('with Shift behind a plain route, runs from the route’s end', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(world, move([u], 20, 10), patrol([u], 20, 20, true));
    const spots = ['20,10', '20,20'];
    expect(visits(world, u, spots, 20 * 60).slice(0, 4)).toEqual([
      ...spots,
      ...spots,
    ]);
  });

  it('fights what it meets, then goes on patrolling', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10, samurai);
    const foe = man(world, 20, 11, settler, 1);
    order(world, patrol([u], 30, 10));
    expect(until(world, () => isDead(foe))).toBe(true);
    expect(until(world, () => tile(u) === '10,10')).toBe(true);
    expect(u.order).toBe(Order.patrol);
  });

  it('ends on a fresh order and on a hold', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    order(world, patrol([u], 20, 10));
    order(world, move([u], 15, 15));
    expect(route(world, u)).toEqual([]);
    order(world, patrol([u], 20, 10));
    order(world, hold(u));
    expect(u.order).toBe(Order.hold);
    expect(route(world, u)).toEqual([]);
  });

  it('is a plain walk for a civilian', () => {
    const world = bareWorld();
    const u = man(world, 10, 10, settler);
    order(world, patrol([u], 20, 10));
    expect(u.order).toBe(Order.move);
    expect(route(world, u)).toEqual([]);
  });
});

describe('hold', () => {
  it('strikes what comes within reach without taking a step', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10);
    const near = man(world, 11, 10, settler, 1);
    const far = man(world, 14, 10, settler, 1);
    order(world, hold(u));
    run(world, 20 * 15);
    expect(isDead(near)).toBe(true);
    expect(isDead(far)).toBe(false);
    expect(tile(u)).toBe('10,10');
    expect(u.targetId).toBe(-1);
    expect(u.order).toBe(Order.hold);
  });

  it('drops the route, and is not for civilians', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    const walker = man(world, 10, 12, settler);
    order(world, move([u, walker], 30, 11), move([u, walker], 30, 30, true));
    order(world, hold(u, walker));
    expect(u.order).toBe(Order.hold);
    expect(route(world, u)).toEqual([]);
    expect(walker.order).toBe(Order.move);
    expect(route(world, walker)).toHaveLength(1);
  });
});

describe('stop', () => {
  it('ends the march and the route, and leaves a hold alone', () => {
    const world = bareWorld();
    const u = man(world, 10, 10);
    const held = man(world, 10, 14);
    order(world, hold(held));
    order(world, attackMove([u], 30, 10), move([u], 30, 30, true));
    run(world, 20);
    order(world, stop(u, held));
    const at = tile(u);
    run(world, 40);
    expect(tile(u)).toBe(at);
    expect(u.order).toBe(Order.none);
    expect(route(world, u)).toEqual([]);
    expect(held.order).toBe(Order.hold);
  });

  it('leaves a carrier’s errand to it', () => {
    const world = bareWorld();
    const u = man(world, 10, 10, settler);
    u.path = [(O + 10) * world.map.size + O + 11];
    order(world, stop(u));
    expect(u.path).toHaveLength(1);
  });
});

describe('attack', () => {
  it('goes for the one named, past another on the way', () => {
    const world = bareWorld(2);
    const u = man(world, 10, 10, samurai);
    const other = man(world, 14, 13, settler, 1);
    const named = man(world, 15, 10, settler, 1);
    order(world, {kind: K.attackTarget, unitIds: [u.id], targetId: named.id});
    expect(until(world, () => isDead(named))).toBe(true);
    expect(isDead(other)).toBe(false);
  });

  it('assaults a building until it falls, and civilians take no part', () => {
    const world = bareWorld(2);
    const tower = placeBuilding(
      world,
      BuildingTypeId.watchtower,
      1,
      O + 20,
      O + 10,
      {
        built: true,
      },
    );
    const squad = [0, 1, 2].map(i => man(world, 12, 9 + i, samurai));
    const walker = man(world, 12, 13, settler);
    order(world, {
      kind: K.attackTarget,
      unitIds: [...squad, walker].map(u => u.id),
      targetId: tower.id,
    });
    expect(walker.order).toBe(Order.none);
    expect(until(world, () => !world.buildings.has(tower.id))).toBe(true);
    run(world, 2);
    expect(squad.every(stands)).toBe(true);
  });

  it('is what a queued attack-move onto an enemy building in sight becomes', () => {
    const world = bareWorld(2);
    const tower = placeBuilding(
      world,
      BuildingTypeId.watchtower,
      1,
      O + 16,
      O + 10,
      {
        built: true,
      },
    );
    const u = man(world, 10, 10);
    order(world, move([u], 12, 14), attackMove([u], 16, 10, {queue: true}));
    expect(until(world, () => u.order === Order.attack)).toBe(true);
    expect(u.targetId).toBe(tower.id);
  });

  it('cannot name what its seat does not see', () => {
    const world = bareWorld(2);
    const tower = placeBuilding(
      world,
      BuildingTypeId.watchtower,
      1,
      O + 40,
      O + 10,
      {built: true},
    );
    const hidden = man(world, 30, 30, settler, 1);
    const u = man(world, 10, 10);
    for (const targetId of [tower.id, hidden.id]) {
      order(world, {kind: K.attackTarget, unitIds: [u.id], targetId});
      expect(u.order).toBe(Order.none);
      expect(u.targetId).toBe(-1);
    }
    // Nor does a walk there turn into an assault, which would tell.
    order(world, move([u], 40, 10));
    expect(u.order).toBe(Order.move);
  });

  it('attack-moves onto a hidden building and takes it on once near', () => {
    const world = bareWorld(2);
    const tower = placeBuilding(
      world,
      BuildingTypeId.watchtower,
      1,
      O + 30,
      O + 10,
      {built: true},
    );
    const u = man(world, 10, 10);
    order(world, attackMove([u], 30, 10));
    expect(u.order).toBe(Order.attackMove);
    expect(until(world, () => u.targetId === tower.id)).toBe(true);
    expect(until(world, () => tower.hp < tower.maxHp)).toBe(true);
  });

  it('is nothing against a building with no place in a fight', () => {
    const world = bareWorld(2);
    const hut = placeBuilding(
      world,
      BuildingTypeId.woodcutter,
      1,
      O + 14,
      O + 10,
      {
        built: true,
      },
    );
    const u = man(world, 10, 10);
    order(world, {kind: K.attackTarget, unitIds: [u.id], targetId: hut.id});
    run(world, 20 * 10);
    expect(u.order).toBe(Order.none);
    expect(hut.hp).toBe(hut.maxHp);
  });
});

describe('blows', () => {
  it('land double from a spear on a horseman, and answer one another', () => {
    const world = bareWorld(2);
    const spear = man(world, 10, 10);
    const rider = man(world, 10.7, 10, samurai, 1);
    tickWorld(world, []);
    expect(rider.maxHp - rider.hp).toBe(20);
    expect(spear.maxHp - spear.hp).toBe(unitDef(samurai).damage);
    expect(spear.targetId).toBe(rider.id);
    expect(rider.targetId).toBe(spear.id);
  });

  it('come from a rider right up to a man on foot, not a spear away', () => {
    for (const foe of [ashigaru, musketeer]) {
      const world = bareWorld(2);
      const rider = man(world, 10, 10, samurai);
      const other = man(world, 15, 10, foe, 1);
      const away = (): number =>
        Math.hypot(rider.x - other.x, rider.y - other.y);
      expect(until(world, () => other.hp < other.maxHp)).toBe(true);
      expect(away()).toBeLessThanOrEqual(SWORD_REACH);
    }
  });

  it('come from riders with their horses nose to nose', () => {
    const world = bareWorld(2);
    const a = man(world, 10, 10, samurai);
    const b = man(world, 15, 10, samurai, 1);
    expect(until(world, () => a.hp < a.maxHp && b.hp < b.maxHp)).toBe(true);
    const away = Math.hypot(a.x - b.x, a.y - b.y);
    expect(away).toBeLessThanOrEqual(RIDERS_REACH);
    // Two charging at each other overshoot a little.
    expect(away).toBeGreaterThan(0.6);
  });

  it('come from a rider told to hold at whoever reaches him', () => {
    const world = bareWorld(2);
    const rider = man(world, 10, 10, samurai);
    order(world, hold(rider));
    const spear = man(world, 13, 10, ashigaru, 1);
    expect(until(world, () => spear.hp < spear.maxHp)).toBe(true);
    expect(rider.x).toBe(O + 10.5);
  });

  it('tell the seat it is under attack, once in a while', () => {
    const world = bareWorld(2);
    man(world, 10, 10);
    man(world, 11, 10, ashigaru, 1);
    run(world, 100);
    expect(world.pendingEvents.filter(e => e.playerId === 1)).toHaveLength(1);
  });
});
