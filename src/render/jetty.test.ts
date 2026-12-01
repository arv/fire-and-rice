import {describe, expect, it} from 'vitest';
import {Rng} from '../shared/rng.ts';
import {placementProblem, type Footprint} from '../sim/footprint.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {generateMap} from '../sim/mapGen.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {
  fitJetty,
  heading,
  type Jetty,
  onJetty,
  type JettyMap,
} from './jetty.ts';

const SIZE = 9;

/** Land at 0.1 with water at -0.7 wherever `wet` says, round tile (4, 4). */
function shore(wet: (x: number, y: number) => boolean): JettyMap {
  const terrain = new Uint8Array(SIZE * SIZE).fill(Terrain.flat);
  const height = new Float32Array(SIZE * SIZE).fill(0.1);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!wet(x, y)) continue;
      terrain[y * SIZE + x] = Terrain.water;
      height[y * SIZE + x] = -0.7;
    }
  }
  return {size: SIZE, terrain, height};
}

const HUT = {x: 4, y: 4, side: 1};

/** How far from the hut's nearest corner the middle of a jetty ever is while
 * over land other than the hut's own tile; 0 if it never is. */
function landUnder(map: JettyMap, f: Footprint, j: Jetty): number {
  let worst = 0;
  for (let t = 0; t <= j.length; t += 0.025) {
    const p = onJetty(j, t);
    const x = Math.floor(p.x);
    const y = Math.floor(p.z);
    if (x === f.x && y === f.y) continue;
    if (map.terrain[y * map.size + x] === Terrain.water) continue;
    const corner = Math.hypot(
      Math.min(Math.abs(p.x - f.x), Math.abs(p.x - f.x - 1)),
      Math.min(Math.abs(p.z - f.y), Math.abs(p.z - f.y - 1)),
    );
    worst = Math.max(worst, corner);
  }
  return worst;
}

describe('fitJetty', () => {
  it.each([
    ['north', (_: number, y: number) => y < 4, 0, -1],
    ['east', (x: number) => x > 4, 1, 0],
    ['south', (_: number, y: number) => y > 4, 0, 1],
    ['west', (x: number) => x < 4, -1, 0],
  ])('turns the hut square to water to the %s', (_, wet, dx, dz) => {
    const j = fitJetty(shore(wet), HUT)!;
    expect(heading(j.turn).x).toBeCloseTo(dx);
    expect(heading(j.turn).z).toBeCloseTo(dz);
  });

  const corners = [
    ['north east', 1, -1],
    ['south east', 1, 1],
    ['south west', -1, 1],
    ['north west', -1, -1],
  ] as const;

  describe.each([
    // A lake's corner: the water lies only cornerwise.
    ['only cornerwise to', (a: boolean, b: boolean) => a && b],
    // The inner corner of a bay: the water wraps two sides.
    ['round two sides to', (a: boolean, b: boolean) => a || b],
  ] as const)('with water %s', (_, joined) => {
    it.each(corners)('the %s, aims into the corner', (_name, dx, dz) => {
      const map = shore((x, y) => joined((x - 4) * dx > 0, (y - 4) * dz > 0));
      const j = fitJetty(map, HUT)!;
      expect(heading(j.turn).x).toBeCloseTo(dx * Math.SQRT1_2);
      expect(heading(j.turn).z).toBeCloseTo(dz * Math.SQRT1_2);
      const tip = onJetty(j, j.length);
      expect(heightAt(map, tip.x, tip.z)).toBeLessThan(WATER_SURFACE - 0.1);
      expect(landUnder(map, HUT, j)).toBeLessThan(0.11);
      expect(j.length).toBeGreaterThan(0.39);
    });
  });

  // The outer corner of a point: water ahead and to both hands.
  it.each([
    ['north', 0, -1],
    ['east', 1, 0],
    ['south', 0, 1],
    ['west', -1, 0],
  ] as const)('runs off the end of a point to the %s', (_, dx, dz) => {
    const map = shore((x, y) => {
      const ahead = (x - 4) * dx + (y - 4) * dz;
      const aside = Math.abs((x - 4) * dz - (y - 4) * dx);
      return ahead > 0 || (ahead === 0 && aside > 0);
    });
    const j = fitJetty(map, HUT)!;
    expect(heading(j.turn).x).toBeCloseTo(dx);
    expect(heading(j.turn).z).toBeCloseTo(dz);
    expect(landUnder(map, HUT, j)).toBeLessThan(0.11);
    expect(j.length).toBeGreaterThan(0.39);
  });

  it('ends out over the water', () => {
    const map = shore((_, y) => y < 4);
    const j = fitJetty(map, HUT)!;
    expect(j.length).toBeGreaterThan(j.shore);
    const tip = onJetty(j, j.length);
    expect(heightAt(map, tip.x, tip.z)).toBeLessThan(WATER_SURFACE - 0.1);
  });

  it('has none with no water in reach', () => {
    expect(
      fitJetty(
        shore(() => false),
        HUT,
      ),
    ).toBeNull();
  });

  it('keeps clear of another jetty where it can', () => {
    const map = shore((_, y) => y < 4);
    // One lying across the way straight out.
    const other = {
      turn: Math.PI / 2,
      x: 4.3,
      z: 3.5,
      length: 0.4,
      shore: 0,
      level: 0,
      stage: {x: 4, z: 3.5},
    };
    const j = fitJetty(map, HUT, [other])!;
    expect(j.turn).not.toBeCloseTo(Math.PI);
  });

  it('crosses no land but its own tile, on every shore of a made map', () => {
    const {map} = generateMap(new Rng(7), 112, 2);
    let sites = 0;
    let without = 0;
    for (let y = 2; y < map.size - 2; y++) {
      for (let x = 2; x < map.size - 2; x++) {
        const problem = placementProblem(
          {map, buildings: []},
          0,
          B.fishery,
          x,
          y,
        );
        if (problem !== null) continue;
        sites++;
        const j = fitJetty(map, {x, y, side: 1});
        if (!j) {
          without++;
          continue;
        }
        // Only past one of the hut's own corners.
        expect(landUnder(map, {x, y, side: 1}, j)).toBeLessThan(0.11);
      }
    }
    expect(sites).toBeGreaterThan(300);
    expect(without / sites).toBeLessThan(0.05);
  });
});

describe('the stage', () => {
  it('stands toward the bank, clear of the ground and the water', () => {
    const map = shore((_, y) => y < 4);
    const j = fitJetty(map, HUT)!;
    expect(j.stage.x).toBeCloseTo(4.5);
    expect(j.stage.z).toBeLessThan(4.5);
    expect(j.stage.z).toBeGreaterThan(4.15);
    expect(j.level).toBeGreaterThan(WATER_SURFACE + 0.11);
    // Under the hut's own middle, and all along the jetty.
    expect(j.level).toBeGreaterThan(heightAt(map, j.stage.x, j.stage.z));
    for (let t = 0; t <= j.length; t += 0.05) {
      const p = onJetty(j, t);
      expect(j.level).toBeGreaterThan(heightAt(map, p.x, p.z));
    }
  });

  it('stays on its tile where the water lies cornerwise', () => {
    const j = fitJetty(
      shore((x, y) => x > 4 && y < 4),
      HUT,
    )!;
    expect(Math.hypot(j.stage.x - 4.5, j.stage.z - 4.5)).toBeLessThan(0.2);
  });
});
