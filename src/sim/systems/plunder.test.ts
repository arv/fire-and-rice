/**
 * Raids for rice: soldiers take up the rice at a rival's door and bring it
 * home, every bag counted; a raider killed on the way drops what it carries
 * for the seat that killed it.
 */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {buildingDef} from '../defs/buildings.ts';
import {RAID_CARRY} from '../defs/combat.ts';
import {goodCount, totalGoods} from '../defs/goods.ts';
import {hashWorld} from '../hash.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import {NO_ID, type Owner, type UnitTypeId} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {blankMap, playMin} from '../map.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld, run} from '../testUtils.ts';
import {
  isDead,
  placeBuilding,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {hurtUnit} from './damage.ts';
import {heapsOf} from './logisticsHeaps.ts';
import {bookings, reserved} from './logisticsJobs.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {peekOrders} from './ordersState.ts';

/** Where the play square starts: coordinates here are counted from it. */
const O = playMin(blankMap(64));

interface Field {
  world: World;
  /** Seat 0's store, far from seat 1's paddy... */
  home: Building;
  /** ...and seat 1's, further off still. */
  rival: Building;
  paddy: Building;
}

/** Two seats, each with a granary for a store (a headquarters would spend
 * rice on settlers), and seat 1's paddy with `rice` stacked at its door.
 * Nobody but whom a test puts there. */
function field(rice: number): Field {
  const world = bareWorld(2, 64);
  const home = placeBuilding(world, B.granary, 0, O + 4, O + 4, {
    built: true,
  });
  const rival = placeBuilding(world, B.granary, 1, O + 54, O + 54, {
    built: true,
  });
  const paddy = placeBuilding(world, B.ricePaddy, 1, O + 30, O + 10, {
    built: true,
  });
  if (rice > 0) paddy.outputs[Good.rice] = rice;
  return {world, home, rival, paddy};
}

function man(
  world: World,
  x: number,
  y: number,
  kind: UnitTypeId = U.ashigaru,
  owner: Owner = 0,
): Unit {
  return spawnUnit(world, kind, owner, O + x + 0.5, O + y + 0.5);
}

/** Three of seat 0's soldiers a few tiles from the paddy. */
function raiders(world: World): Unit[] {
  return [man(world, 26, 12), man(world, 26, 13), man(world, 26, 14)];
}

function plunder(units: readonly Unit[], b: Building): SimCommand {
  return {kind: K.plunder, unitIds: units.map(u => u.id), buildingId: b.id};
}

function rice(pile: Building['stock']): number {
  return goodCount(pile, Good.rice);
}

/** Tick until `done`, at most `limit` ticks. */
function until(world: World, done: () => boolean, limit = 2400): void {
  for (let t = 0; t < limit && !done(); t++) run(world, 1);
}

describe('plunder', () => {
  it('takes the rice stacked at a paddy, a load to a soldier, and brings it home', () => {
    const {world, home, paddy} = field(5);
    const party = raiders(world);
    const mark = markLedger(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    until(world, () => rice(paddy.outputs) === 0);
    // Every bag that left the stack is in somebody's hands.
    expect(rice(paddy.outputs)).toBe(0);
    const held = party.map(u => (u.carryGood === Good.rice ? u.carryCount : 0));
    expect(Math.max(...held)).toBe(RAID_CARRY);
    expect(held.reduce((a, b) => a + b, 0)).toBe(5);
    // On its back it fights nobody: it walks home under a plain move.
    expect(party.every(u => u.order === Order.move)).toBe(true);
    until(world, () => party.every(u => u.carryCount === 0));
    expect(rice(home.stock)).toBe(5);
    expect(party.every(u => u.order === Order.none)).toBe(true);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it("takes from a rival's store, and only as much as it carries", () => {
    const {world, home, rival} = field(0);
    rival.stock[Good.rice] = 9;
    const party = [man(world, 50, 52), man(world, 51, 52)];
    const mark = markLedger(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, rival)}]);
    until(world, () => rice(home.stock) === 2 * RAID_CARRY);
    expect(rice(home.stock)).toBe(2 * RAID_CARRY);
    expect(rice(rival.stock)).toBe(9 - 2 * RAID_CARRY);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it("leaves the rice a carrier of the owner's is coming for", () => {
    const {world, home, paddy} = field(4);
    // Seat 1's carrier, by its granary and far from the paddy, is sent for
    // what is stacked there.
    man(world, 52, 52, U.settler, 1);
    until(world, () => reserved(bookings(world), paddy.id, Good.rice) > 0);
    const booked = reserved(bookings(world), paddy.id, Good.rice);
    expect(booked).toBeGreaterThan(0);
    const party = raiders(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    // Through the raid, nothing booked is missing from the stack.
    for (let t = 0; t < 600; t++) {
      expect(checkInvariants(world).violations).toEqual([]);
      if (party.every(u => u.order === Order.none)) break;
      run(world, 1);
    }
    const held = party.reduce((n, u) => n + u.carryCount, 0);
    expect(rice(home.stock) + held).toBe(4 - booked);
  });

  it('leaves a soldier standing at the door when there is nothing to take', () => {
    const {world, home, paddy} = field(0);
    const party = raiders(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    run(world, 600);
    expect(party.every(u => u.carryCount === 0)).toBe(true);
    expect(party.every(u => u.order === Order.none)).toBe(true);
    expect(rice(home.stock)).toBe(0);
  });

  it('is refused for what the seat cannot see, its own, a lord, or civilians', () => {
    const {world, home, paddy, rival} = field(4);
    rival.stock[Good.rice] = 4;
    home.stock[Good.rice] = 4;
    // Seat 0's soldiers stand by the paddy; the rival's store is far out of
    // their sight.
    const party = raiders(world);
    const settler = man(world, 27, 12, U.settler);
    run(world, 1, [
      {playerId: 0, cmd: plunder(party, rival)},
      {playerId: 0, cmd: plunder(party, home)},
      {playerId: 0, cmd: plunder([settler], paddy)},
    ]);
    // Nobody set out.
    for (const u of [...party, settler]) {
      expect(u.order).toBe(Order.none);
      expect(peekOrders(world, u)?.raidId ?? NO_ID).toBe(NO_ID);
    }
    run(world, 600);
    expect(rice(rival.stock)).toBe(4);
    expect(rice(home.stock)).toBe(4);
    expect(rice(paddy.outputs)).toBe(4);
    // A vassal takes nothing from its lord.
    world.players[0]!.lord = 1;
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    expect(party.every(u => u.order === Order.none)).toBe(true);
    run(world, 600);
    expect(rice(paddy.outputs)).toBe(4);
    expect(party.every(u => u.carryCount === 0)).toBe(true);
  });

  it('is refused for anything but a built paddy or store', () => {
    const {world} = field(0);
    // In sight of the party, by the paddy.
    const tower = placeBuilding(world, B.watchtower, 1, O + 30, O + 16, {
      built: true,
    });
    const site = placeBuilding(world, B.granary, 1, O + 21, O + 12);
    for (const b of [tower, site]) {
      const party = raiders(world);
      run(world, 1, [{playerId: 0, cmd: plunder(party, b)}]);
      for (const u of party) {
        expect(u.order, buildingDef(b.type).key).toBe(Order.none);
        expect(peekOrders(world, u)?.raidId ?? NO_ID).toBe(NO_ID);
      }
    }
  });

  it('is called off by the next order', () => {
    const {world, paddy} = field(4);
    const party = raiders(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    run(world, 1, [
      {
        playerId: 0,
        cmd: {
          kind: K.moveUnits,
          unitIds: party.map(u => u.id),
          x: O + 10,
          y: O + 40,
          queue: false,
        },
      },
    ]);
    run(world, 600);
    expect(rice(paddy.outputs)).toBe(4);
    expect(party.every(u => u.carryCount === 0)).toBe(true);
  });

  it('brings home what a soldier has in hand once its other order is done', () => {
    const {world, home, paddy} = field(4);
    const party = raiders(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    until(world, () => rice(paddy.outputs) === 0);
    // Sent on elsewhere with the rice, it takes the rice home after.
    run(world, 1, [
      {
        playerId: 0,
        cmd: {
          kind: K.attackMove,
          unitIds: party.map(u => u.id),
          x: O + 40,
          y: O + 20,
          queue: false,
          half: false,
        },
      },
    ]);
    run(world, 40);
    expect(rice(home.stock)).toBe(0);
    until(world, () => rice(home.stock) === 4);
    expect(rice(home.stock)).toBe(4);
  });

  it("drops a killed raider's load where it falls, for the seat that killed it", () => {
    const {world, rival, paddy} = field(5);
    const party = raiders(world);
    const mark = markLedger(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    until(world, () => rice(paddy.outputs) === 0);
    run(world, 20);
    // A carrier of seat 1's, to fetch what falls. (Here before, it would have
    // come for the stack, which a raid leaves to it.)
    man(world, 53, 50, U.settler, 1);
    for (const u of party) {
      const load = u.carryCount;
      expect(hurtUnit(world, u, u.hp, 1)).toBe(true);
      expect(u.carryCount).toBe(0);
      // Where it fell, whole.
      const tile = tileIdx(Math.floor(u.x), Math.floor(u.y), world.map.size);
      const heap = heapsOf(world, 1).find(h => h.tile === tile)!;
      expect(heap.goods[Good.rice]).toBeGreaterThanOrEqual(load);
    }
    const heaps = heapsOf(world, 1);
    expect(heaps.reduce((n, h) => n + totalGoods(h.goods), 0)).toBe(5);
    expect(heapsOf(world, 0)).toEqual([]);
    expect(checkLedger(world, mark)).toEqual([]);
    // Seat 1's carrier brings every bag in.
    until(world, () => rice(rival.stock) === 5, 12_000);
    expect(rice(rival.stock)).toBe(5);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('slows a raider to a loaded pace, so that one soldier runs it down', () => {
    const {world, home, paddy} = field(2);
    const raider = man(world, 26, 12);
    run(world, 1, [{playerId: 0, cmd: plunder([raider], paddy)}]);
    until(world, () => raider.carryCount === 2);
    // A defender two tiles behind it, as it makes for home.
    const defender = spawnUnit(world, U.ashigaru, 1, raider.x + 2, raider.y);
    run(world, 1, [
      {
        playerId: 1,
        cmd: {
          kind: K.attackTarget,
          unitIds: [defender.id],
          targetId: raider.id,
        },
      },
    ]);
    const from = {x: raider.x, y: raider.y};
    until(world, () => isDead(raider), 1200);
    expect(isDead(raider)).toBe(true);
    // Within some 20 tiles of where the chase began.
    expect(Math.hypot(raider.x - from.x, raider.y - from.y)).toBeLessThan(25);
    expect(rice(home.stock)).toBe(0);
    expect(heapsOf(world, 1).reduce((n, h) => n + totalGoods(h.goods), 0)).toBe(
      2,
    );
  });

  it('carries on the same after a save and load', () => {
    const {world, paddy} = field(5);
    const party = raiders(world);
    run(world, 1, [{playerId: 0, cmd: plunder(party, paddy)}]);
    run(world, 30);
    const copy = deserializeWorld(serializeWorld(world));
    run(world, 400);
    run(copy, 400);
    expect(hashWorld(copy)).toBe(hashWorld(world));
    expect(rice(paddy.outputs)).toBe(0);
  });
});
