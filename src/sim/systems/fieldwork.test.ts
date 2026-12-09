/** The forester and the scribe, and what shrines and temples do for those
 * around them. */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {auraOn, footprintGap, footprintInReach} from '../auras.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {village, type Village} from '../debug/scenario.ts';
import {FOREST_LANE_EVERY, SURVEY_TICKS} from '../defs/buildings.ts';
import {doorTile, footprintDistance, footprintOf} from '../footprint.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {run} from '../testUtils.ts';
import {placeBuilding, spawnUnit, type Building} from '../world.ts';
import {takeUpPost} from './staffing.ts';

const MINUTE = 20 * 60;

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

/** A building with its worker already at the door. */
function staffed(
  v: Village,
  type: BuildingType,
  dx: number,
  dy: number,
): Building {
  const b = built(v, type, dx, dy);
  const door = doorTile(footprintOf(b), b.facing);
  const unit = spawnUnit(
    v.world,
    UnitTypeId.settler,
    0,
    door.x + 0.5,
    door.y + 0.5,
  );
  takeUpPost(v.world, unit, b);
  return b;
}

function saplings(v: Village): number[] {
  const out: number[] = [];
  v.world.map.node.forEach((node, i) => {
    if (node === Node.sapling) out.push(i);
  });
  return out;
}

describe('a forester', () => {
  it('plants within reach, clear of walls and of the lanes', () => {
    const v = village();
    const forester = staffed(v, BuildingTypeId.forester, 10, 0);
    run(v.world, 3 * MINUTE);
    const {size} = v.world.map;
    const planted = saplings(v);
    // One about every 8 seconds: at most 23 in 3 minutes (22.5),
    // fewer for walking.
    expect(planted.length).toBeGreaterThanOrEqual(16);
    expect(planted.length).toBeLessThanOrEqual(23);
    for (const i of planted) {
      const x = i % size;
      const y = (i / size) | 0;
      expect(
        footprintDistance(footprintOf(forester), x, y),
      ).toBeLessThanOrEqual(6);
      expect(x % FOREST_LANE_EVERY).not.toBe(0);
      expect(y % FOREST_LANE_EVERY).not.toBe(0);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const at = tileIdx(x + dx, y + dy, size);
          expect(v.world.map.buildingAt[at]).toBe(-1);
        }
      }
    }
    expect(forester.productivity).toBeGreaterThan(0.2);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });
});

describe('a scribe', () => {
  it('surveys each paddy in reach once, a minute apiece', () => {
    const v = village();
    const near = built(v, BuildingTypeId.ricePaddy, 10, 0);
    const far = built(v, BuildingTypeId.ricePaddy, 10, 18);
    staffed(v, BuildingTypeId.scribeHouse, 10, 4);
    run(v.world, SURVEY_TICKS - 20);
    expect(near.surveyed).toBe(false);
    run(v.world, MINUTE);
    expect(near.surveyed).toBe(true);
    run(v.world, 3 * MINUTE);
    expect(far.surveyed).toBe(false);
    expect(checkInvariants(v.world).violations).toEqual([]);
  });
});

describe('shrines and temples', () => {
  it('count the gap between walls', () => {
    const a = {x: 0, y: 0, side: 2};
    expect(footprintGap(a, {x: 2, y: 0, side: 1})).toBe(1);
    expect(footprintGap(a, {x: 5, y: 7, side: 1})).toBe(6);
    expect(footprintGap({x: 5, y: 7, side: 1}, a)).toBe(6);
  });

  it('reach round, over about the ground the square ring held', () => {
    for (const side of [1, 2, 3]) {
      for (const radius of [6, 8, 9, 12]) {
        const a = {x: 40, y: 40, side};
        let tiles = 0;
        for (let y = 0; y < 90; y++) {
          for (let x = 0; x < 90; x++) {
            if (footprintInReach(a, {x, y, side: 1}, radius)) tiles++;
          }
        }
        const square = (side + 2 * radius) ** 2;
        expect(Math.abs(tiles - square) / square).toBeLessThan(0.035);
        // As far straight out as the square, give or take a tile, and well
        // short of its corner.
        const out = (d: number) => ({x: 40 + side - 1 + d, y: 40, side: 1});
        expect(footprintInReach(a, out(radius), radius)).toBe(true);
        expect(footprintInReach(a, out(radius + 3), radius)).toBe(false);
        const corner = {...out(radius), y: 40 + side - 1 + radius};
        expect(footprintInReach(a, corner, radius)).toBe(false);
      }
    }
    // Any tile of a larger building is enough.
    const one = {x: 40, y: 40, side: 1};
    expect(footprintInReach(one, {x: 31, y: 40, side: 3}, 6)).toBe(true);
    expect(footprintInReach(one, {x: 30, y: 40, side: 3}, 6)).toBe(false);
  });

  it('give the better bonus, never both', () => {
    const kiln = {type: BuildingTypeId.charcoalKiln, owner: 0, x: 10, y: 10};
    const shrine = {type: BuildingTypeId.shrine, owner: 0, x: 16, y: 10};
    const temple = {type: BuildingTypeId.temple, owner: 0, x: 18, y: 10};
    expect(auraOn(kiln, [shrine])).toEqual({
      bonus: 0.1,
      from: BuildingTypeId.shrine,
    });
    expect(auraOn(kiln, [shrine, temple]).bonus).toBe(0.2);
    // Seven tiles straight out is in a shrine's circle, eight is not; five
    // along and five across is past it too. Another seat's helps nobody.
    expect(auraOn(kiln, [{...shrine, x: 17}]).bonus).toBe(0.1);
    expect(auraOn(kiln, [{...shrine, x: 18}]).bonus).toBe(0);
    expect(auraOn(kiln, [{...shrine, x: 16, y: 16}]).bonus).toBe(0);
    expect(auraOn(kiln, [{...shrine, owner: 1}]).bonus).toBe(0);
    expect(auraOn(kiln, [temple], PolicyId.freeMarkets).bonus).toBe(0.1);
  });

  it('shorten a cycle only while the priest is there', () => {
    const v = village();
    const kiln = staffed(v, BuildingTypeId.charcoalKiln, 10, 0);
    kiln.inputs = {[GoodId.log]: 2};
    built(v, BuildingTypeId.shrine, 12, 0);
    run(v.world, 2);
    expect(kiln.cycleTicks).toBe(600);

    const w = village();
    const quick = staffed(w, BuildingTypeId.charcoalKiln, 10, 0);
    quick.inputs = {[GoodId.log]: 2};
    staffed(w, BuildingTypeId.shrine, 12, 0);
    run(w.world, 2);
    expect(quick.cycleTicks).toBe(Math.round(600 / 1.1));
  });
});
