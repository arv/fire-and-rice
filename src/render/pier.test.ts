import {describe, expect, it} from 'vitest';
import type {Facing} from '../sim/footprint.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {seaSide} from '../sim/sea.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {heading, keepsToWater, onJetty} from './jetty.ts';
import {fitPier, pierAt, PIER_WIDTH} from './pier.ts';

const SIZE = 24;
const HARBOUR = {x: 10, y: 10, side: 3};

/** Land at 0.1 with sea wherever `wet` says, from the harbour's middle
 * tile. */
function coast(wet: (dx: number, dy: number) => boolean): MapView {
  const terrain = new Uint8Array(SIZE * SIZE).fill(Terrain.flat);
  const height = new Float32Array(SIZE * SIZE).fill(0.1);
  const sea = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!wet(x - 11, y - 11)) continue;
      terrain[y * SIZE + x] = Terrain.water;
      height[y * SIZE + x] = -0.6;
      sea[y * SIZE + x] = 1;
    }
  }
  return {size: SIZE, terrain, height, sea} as unknown as MapView;
}

function pierOn(map: MapView) {
  const side = seaSide(map, HARBOUR) as Facing;
  return fitPier(map, HARBOUR, side);
}

describe('fitPier', () => {
  it.each([
    ['north', 0, -1],
    ['east', 1, 0],
    ['south', 0, 1],
    ['west', -1, 0],
  ] as const)('runs straight out to sea to the %s', (_, dx, dz) => {
    const map = coast((x, y) => x * dx + y * dz > 1);
    const {line, arm, moor} = pierOn(map)!;
    expect(heading(line.turn).x).toBeCloseTo(dx);
    expect(heading(line.turn).z).toBeCloseTo(dz);
    // Bent round a berth: the arm lies across the end, over water, and the
    // boat lies along it, between it and the shore.
    expect(arm).not.toBeNull();
    expect(heading(arm!.turn).x * dx + heading(arm!.turn).z * dz).toBeCloseTo(
      0,
    );
    const end = onJetty(arm!, arm!.length);
    expect(heightAt(map, end.x, end.z)).toBeLessThan(WATER_SURFACE - 0.08);
    expect(moor.heading).toBeCloseTo(arm!.turn);
    const out = (x: number, y: number): number => x * dx + y * dz;
    expect(out(moor.x, moor.y)).toBeLessThan(out(end.x, end.z));
    const tip = onJetty(line, line.length);
    expect(heightAt(map, tip.x, tip.z)).toBeLessThan(WATER_SURFACE - 0.19);
    // The boat lies on water, clear of the planks.
    expect(heightAt(map, moor.x, moor.y)).toBeLessThan(WATER_SURFACE - 0.1);
    expect(line.level).toBeGreaterThan(WATER_SURFACE + 0.13);
    // It starts back from the bank, on ground as high as its planks.
    expect(heightAt(map, line.x, line.z)).toBeGreaterThan(line.level - 0.05);
  });

  it.each([
    ['north east', 1, -1],
    ['south east', 1, 1],
    ['south west', -1, 1],
    ['north west', -1, -1],
  ] as const)('runs aslant past the corner to sea to the %s', (_, dx, dz) => {
    const map = coast((x, y) => x * dx > 1 && y * dz > 1);
    const {line, moor} = pierOn(map)!;
    expect(heading(line.turn).x * dx).toBeGreaterThan(0.2);
    expect(heading(line.turn).z * dz).toBeGreaterThan(0.2);
    const tip = onJetty(line, line.length);
    expect(heightAt(map, tip.x, tip.z)).toBeLessThan(WATER_SURFACE - 0.19);
    expect(
      keepsToWater(map, HARBOUR, line, line.length, PIER_WIDTH / 2, 0.3),
    ).toBe(true);
    expect(heightAt(map, moor.x, moor.y)).toBeLessThan(WATER_SURFACE);
  });

  it('runs up an inlet three tiles wide', () => {
    const map = coast((x, y) => (y < -1 && Math.abs(x) <= 1) || y < -6);
    const {line} = pierOn(map)!;
    expect(heading(line.turn).z).toBeCloseTo(-1);
  });

  it('has none where the sea has been taken away', () => {
    const map = coast(() => false);
    expect(fitPier(map, HARBOUR, 0)).toBeNull();
  });

  it('knows the boat at its berth, and no other', () => {
    const pier = pierOn(coast((_, y) => y < -1))!;
    expect(pierAt([pier], pier.berth.x, pier.berth.y)).toBe(pier);
    expect(pierAt([pier], pier.berth.x + 1, pier.berth.y)).toBeNull();
  });
});
