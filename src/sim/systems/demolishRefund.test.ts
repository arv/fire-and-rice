/** The refund for a demolished building is left where it stood and carried
 * to a store like any other load (Erik, 2026-12-05). */
import {describe, expect, it} from 'vitest';
import {snapHeaps} from '../../protocol/snapshot.ts';
import {tileIdx} from '../../shared/grid.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {spawnSettlers, village, type Village} from '../debug/scenario.ts';
import {goodCount} from '../defs/goods.ts';
import {forEachFootprintTile, footprintOf} from '../footprint.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import {playMin} from '../map.ts';
import {bareWorld, run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {destroyBuilding, placeBuilding, type Building} from '../world.ts';
import {heapsOf} from './logisticsHeaps.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';

const MINUTE = 20 * 60;

function demolish(v: Village, b: Building): void {
  tickWorld(v.world, [
    {playerId: 0, cmd: {kind: K.demolish, buildingId: b.id}},
  ]);
}

/** A finished woodcutter: it cost 2 logs, so demolishing gives back 1. */
function hut(v: Village): Building {
  return placeBuilding(
    v.world,
    BuildingTypeId.woodcutter,
    0,
    v.at.x + 8,
    v.at.y,
    {built: true},
  );
}

function logs(v: Village): number {
  return goodCount(v.hq.stock, GoodId.log);
}

describe('the demolish refund', () => {
  it('is not on the shelves the moment the building is pulled down', () => {
    const v = village();
    const b = hut(v);
    const before = logs(v);
    demolish(v, b);
    expect(logs(v)).toBe(before);
  });

  it('is carried to the store, exactly what refundOf gives', () => {
    const v = village();
    const b = hut(v);
    const before = logs(v);
    const mark = markLedger(v.world);
    demolish(v, b);
    run(v.world, 2 * MINUTE);
    expect(logs(v)).toBe(before + 1);
    expect(checkLedger(v.world, mark)).toEqual([]);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });

  it('frees the ground at once', () => {
    const v = village();
    const b = hut(v);
    const tiles: number[] = [];
    forEachFootprintTile(footprintOf(b), (x, y) =>
      tiles.push(tileIdx(x, y, v.world.map.size)),
    );
    demolish(v, b);
    expect(tiles.every(i => v.world.map.buildingAt[i] === -1)).toBe(true);
  });

  it('gives nothing for a building lost in a fight', () => {
    const v = village();
    const b = hut(v);
    const before = logs(v);
    destroyBuilding(v.world, b);
    run(v.world, 2 * MINUTE);
    expect(logs(v)).toBe(before);
    expect(heapsOf(v.world, 0)).toEqual([]);
  });

  it('lies at the door where the building stood until it is carried off', () => {
    const v = village();
    const b = hut(v);
    const door = doorIdx(v.world, b);
    const mark = markLedger(v.world);
    demolish(v, b);
    const [heap, ...more] = heapsOf(v.world, 0);
    expect(more).toEqual([]);
    expect(heap).toMatchObject({tile: door, goods: {[GoodId.log]: 1}});
    expect(checkLedger(v.world, mark)).toEqual([]);
    run(v.world, 2 * MINUTE);
    expect(heapsOf(v.world, 0)).toEqual([]);
  });

  it('waits while no store takes it, and is not lost', () => {
    // A granary takes food alone, so there is nowhere for logs to go.
    const world = bareWorld();
    const middle = playMin(world.map) + 32;
    const granary = placeBuilding(
      world,
      BuildingTypeId.granary,
      0,
      middle,
      middle,
      {built: true},
    );
    spawnSettlers(world, 0, middle + 1, middle + 5, 10);
    const b = placeBuilding(
      world,
      BuildingTypeId.woodcutter,
      0,
      middle + 8,
      middle,
      {built: true},
    );
    const mark = markLedger(world);
    tickWorld(world, [
      {playerId: 0, cmd: {kind: K.demolish, buildingId: b.id}},
    ]);
    run(world, 2 * MINUTE);
    expect(heapsOf(world, 0).map(h => h.goods)).toEqual([{[GoodId.log]: 1}]);
    expect(granary.stock).toEqual({});
    expect(checkLedger(world, mark)).toEqual([]);
    // A store that takes everything is built, and the refund is carried there.
    const hq = placeBuilding(
      world,
      BuildingTypeId.headquarters,
      0,
      middle,
      middle + 10,
      {built: true},
    );
    run(world, 2 * MINUTE);
    expect(heapsOf(world, 0)).toEqual([]);
    expect(goodCount(hq.stock, GoodId.log)).toBe(1);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('moves aside when a building goes up over it, and is still carried', () => {
    const v = village();
    const b = hut(v);
    const door = doorIdx(v.world, b);
    demolish(v, b);
    // Cover the door tile with another building.
    const size = v.world.map.size;
    const over = placeBuilding(
      v.world,
      BuildingTypeId.woodcutter,
      0,
      door % size,
      (door / size) | 0,
      {built: true},
    );
    const before = logs(v);
    run(v.world, 1);
    const [heap] = heapsOf(v.world, 0);
    expect(heap).toBeDefined();
    expect(v.world.map.blocked[heap!.tile]).toBe(0);
    expect(over.dead).toBe(false);
    run(v.world, 2 * MINUTE);
    expect(heapsOf(v.world, 0)).toEqual([]);
    expect(logs(v)).toBe(before + 1);
  });

  it('is told to the view as goods on a tile, and gone from it once carried', () => {
    const v = village();
    const b = hut(v);
    const door = doorIdx(v.world, b);
    const size = v.world.map.size;
    demolish(v, b);
    expect(snapHeaps(v.world)).toMatchObject([
      {
        owner: 0,
        x: door % size,
        y: (door / size) | 0,
        goods: {[GoodId.log]: 1},
      },
    ]);
    run(v.world, 2 * MINUTE);
    expect(snapHeaps(v.world)).toEqual([]);
  });
});
