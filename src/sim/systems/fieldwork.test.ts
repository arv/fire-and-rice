/** The forester and the scribe, and what shrines and temples do for those
 * around them. */
import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import {auraOn, footprintGap} from '../auras.ts';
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
    // One about every 12.5 seconds.
    expect(planted.length).toBeGreaterThanOrEqual(10);
    expect(planted.length).toBeLessThanOrEqual(16);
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

  it('give the better bonus, never both', () => {
    const kiln = {type: BuildingTypeId.charcoalKiln, owner: 0, x: 10, y: 10};
    const shrine = {type: BuildingTypeId.shrine, owner: 0, x: 16, y: 10};
    const temple = {type: BuildingTypeId.temple, owner: 0, x: 18, y: 10};
    expect(auraOn(kiln, [shrine])).toEqual({
      bonus: 0.1,
      from: BuildingTypeId.shrine,
    });
    expect(auraOn(kiln, [shrine, temple]).bonus).toBe(0.2);
    // A tile past a shrine's reach, and another seat's.
    expect(auraOn(kiln, [{...shrine, x: 17}]).bonus).toBe(0);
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
