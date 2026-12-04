import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {describe, expect, it} from 'vitest';
import type {BlockPart, Part} from '../../../tools/art/recipes/types.ts';
import {heightsOf, massOver} from './massing.ts';
import {LIFT, scaffoldParts, scaffoldTiers} from './scaffold.ts';

/** A box standing on the ground: west to east, north to south, and its top. */
function box(
  west: number,
  east: number,
  north: number,
  south: number,
  top: number,
): THREE.BufferGeometry {
  return new THREE.BoxGeometry(east - west, top, south - north).translate(
    (west + east) / 2,
    top / 2,
    (north + south) / 2,
  );
}

function heights(...parts: THREE.BufferGeometry[]) {
  return heightsOf(mergeGeometries(parts)!, 4);
}

/** A hall, a tower over its middle, and a banner's pole in the yard. */
const keep = (): ReturnType<typeof heights> =>
  heights(
    box(-3, 3, -3, 2, 4),
    box(-1.6, 1.6, -2, 1, 10),
    box(3.6, 3.7, 3.6, 3.7, 6),
  );

const poles = (parts: readonly Part[]): BlockPart[] =>
  parts.filter(
    (p): p is BlockPart =>
      'block' in p &&
      p.block === 'drum' &&
      (p.tilt?.[0] ?? 0) === 0 &&
      (p.tilt?.[1] ?? 0) === 0,
  );

describe('a model’s bulk', () => {
  it('is as wide as what stands over a height, thin things left out', () => {
    const h = keep();
    const hall = massOver(h, 2)!;
    expect(hall.west).toBeCloseTo(-3, 1);
    expect(hall.east).toBeCloseTo(3, 1);
    expect(hall.north).toBeCloseTo(-3, 1);
    expect(hall.south).toBeCloseTo(2, 1);
    expect(hall.top).toBeCloseTo(10, 1);
    const tower = massOver(h, 5)!;
    // The banner's pole is over five too, and is no part of it.
    expect(tower.west).toBeCloseTo(-1.6, 1);
    expect(tower.east).toBeCloseTo(1.6, 1);
    expect(tower.south).toBeCloseTo(1, 1);
    expect(massOver(h, 11)).toBeNull();
  });
});

describe('a scaffold', () => {
  it('rings the hall from the ground and the tower from the hall’s roof', () => {
    const tiers = scaffoldTiers(keep(), 4);
    expect(tiers).toHaveLength(2);
    const [hall, tower] = tiers as [(typeof tiers)[0], (typeof tiers)[0]];
    expect(hall.foot).toBe(0);
    expect(hall.top).toBeCloseTo(4, 0);
    // A step outside the walls, and not out to the footprint's edge.
    expect(hall.west).toBeLessThan(-3);
    expect(hall.west).toBeGreaterThan(-3.6);
    expect(hall.south).toBeGreaterThan(2);
    expect(hall.south).toBeLessThan(2.6);
    expect(tower.foot).toBeGreaterThan(3.9);
    expect(tower.top).toBeCloseTo(10, 0);
    expect(tower.east).toBeGreaterThan(1.6);
    expect(tower.east).toBeLessThan(2.2);
  });

  it('keeps to the footprint, give or take a hand', () => {
    const [tier] = scaffoldTiers(heights(box(-4, 4, -4, 4, 3)), 4);
    expect(tier!.east).toBeLessThanOrEqual(4.15);
    expect(tier!.north).toBeGreaterThanOrEqual(-4.15);
  });

  it('stands its poles clear of the walls, on the ground or on the roof below', () => {
    const h = keep();
    const parts = scaffoldParts(h, 4, 1);
    const upright = poles(parts);
    expect(upright.length).toBeGreaterThan(12);
    for (const {at, size} of upright) {
      const [x, foot, z] = at;
      const inHall = x > -3 && x < 3 && z > -3 && z < 2;
      const inTower = x > -1.6 && x < 1.6 && z > -2 && z < 1;
      expect(inTower).toBe(false);
      if (inHall) {
        // On the hall's roof, not down through it.
        expect(foot).toBeGreaterThan(3.5);
      } else {
        // Deep enough for the shader to set it on the ground of a slope.
        expect(foot).toBeLessThan(-2);
        // No higher than the hall and a pole's end.
        expect(foot + size[1]).toBeLessThan(5);
      }
    }
  });

  it('is the same each time, and sized to people', () => {
    const h = keep();
    expect(scaffoldParts(h, 4, 3)).toEqual(scaffoldParts(h, 4, 3));
    expect(LIFT).toBeGreaterThan(1.6);
    expect(LIFT).toBeLessThan(2.1);
  });

  it('is put up round something low too', () => {
    const tiers = scaffoldTiers(heights(box(-1, 1, -2, 0, 1.4)), 2);
    expect(tiers).toHaveLength(1);
    expect(tiers[0]!.foot).toBe(0);
  });
});
