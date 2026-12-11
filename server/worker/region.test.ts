import {describe, expect, it} from 'vitest';
import {distanceKm, pickRegion, REGIONS} from './region.ts';

const stockholm = {lat: 59.3, lon: 18.1};
const london = {lat: 51.5, lon: -0.1};
const madrid = {lat: 40.4, lon: -3.7};
const newYork = {lat: 40.7, lon: -74.0};
const tokyo = {lat: 35.7, lon: 139.7};
const sydney = {lat: -33.9, lon: 151.2};

describe('pickRegion', () => {
  it('names no region when nobody said where they are', () => {
    expect(pickRegion([])).toBeUndefined();
  });

  it('plays a table of Europeans in western Europe', () => {
    expect(pickRegion([stockholm, london, madrid])).toBe('weur');
  });

  it('plays a lone player where they are', () => {
    expect(pickRegion([tokyo])).toBe('apac');
    expect(pickRegion([sydney])).toBe('oc');
    expect(pickRegion([newYork])).toBe('enam');
  });

  it('keeps the farthest player closest rather than favouring the many', () => {
    // Three in Europe and one in Tokyo: the middle of Europe is a long way
    // from Tokyo, and somewhere between serves the table better.
    const region = pickRegion([stockholm, london, madrid, tokyo]);
    const worst = (r: keyof typeof REGIONS): number =>
      Math.max(
        ...[stockholm, london, madrid, tokyo].map(p =>
          distanceKm(p, REGIONS[r]),
        ),
      );
    expect(region).toBeDefined();
    for (const other of Object.keys(REGIONS) as (keyof typeof REGIONS)[]) {
      expect(worst(region!)).toBeLessThanOrEqual(worst(other));
    }
    expect(region).not.toBe('weur');
  });
});

describe('distanceKm', () => {
  it('measures London to New York at about 5570 km', () => {
    expect(distanceKm(london, newYork)).toBeGreaterThan(5500);
    expect(distanceKm(london, newYork)).toBeLessThan(5650);
  });
});
