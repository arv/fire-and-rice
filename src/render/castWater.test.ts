import {describe, expect, it} from 'vitest';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {Rng} from '../shared/rng.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {generateMap} from '../sim/mapGen.ts';
import {CAST_WATER, FISHER_WORKS} from './art/workClipsFields.ts';
import {fishingSpot} from './fishingSpot.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {fitJetty} from './jetty.ts';
import {castingSpot, deckFor} from './jettyWalk.ts';

/** How far the water may stand from where a cast has it, in metres: its net
 * lands a hand above that and sinks half a metre, so it still goes in. */
const NEAR = 0.26;
/** How near it stands to one cast or another wherever it stands between
 * them, as they are half a metre apart: a jetty is fished from at least
 * where it stands this near. */
const REACHED = 0.25;

const {map} = generateMap(new Rng(7), 80, 2);

/** The water a fisher's cast is made for, about its feet, in metres. */
const castWater = (work: number | undefined): number =>
  CAST_WATER[FISHER_WORKS[work ?? 0]!];

/** Where the water really stands about feet at `floor`, in metres. */
const realWater = (floor: number): number =>
  (WATER_SURFACE - floor) * METRES_PER_TILE;

const isWater = (x: number, y: number): boolean =>
  x >= 0 &&
  y >= 0 &&
  x < map.size &&
  y < map.size &&
  map.terrain[y * map.size + x] === Terrain.water;

/** Every tile about (x, y) but itself. */
function* around(x: number, y: number): Generator<[number, number]> {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx !== 0 || dy !== 0) yield [x + dx, y + dy];
    }
  }
}

const land = (x: number, y: number): boolean =>
  x >= 0 &&
  y >= 0 &&
  x < map.size &&
  y < map.size &&
  !isWater(x, y) &&
  map.blocked[y * map.size + x] === 0;

describe('the water a fisher casts on', () => {
  it('is where the cast has it, for one at any bank beside a school', () => {
    let seen = 0;
    for (let i = 0; i < map.node.length; i++) {
      if (map.node[i] !== Node.fish) continue;
      const fx = i % map.size;
      const fy = (i / map.size) | 0;
      for (const [x, y] of around(fx, fy)) {
        if (!land(x, y)) continue;
        // As the sim has it: in the middle of its tile, looking at the fish.
        const spot = fishingSpot(
          map,
          x + 0.5,
          y + 0.5,
          Math.atan2(fx - x, fy - y),
        )!;
        const real = realWater(heightAt(map, spot.x, spot.y));
        expect(
          Math.abs(castWater(spot.work) - real),
          `from ${x},${y} at the school on ${fx},${fy}, in ${real} m of water`,
        ).toBeLessThan(NEAR);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('is where the cast has it, for one on any jetty it fishes from', () => {
    let seen = 0;
    // Those it does not fish from: the planks of a hut under a hill, higher
    // over the water than any cast is made for.
    let high = 0;
    for (let i = 0; i < map.terrain.length; i++) {
      const x = i % map.size;
      const y = (i / map.size) | 0;
      if (!land(x, y)) continue;
      if (![...around(x, y)].some(([wx, wy]) => isWater(wx, wy))) continue;
      const jetty = fitJetty(map, {x, y, side: 1});
      if (!jetty) continue;
      const real = realWater(jetty.level);
      const off = Math.abs(castWater(castingSpot(jetty).work) - real);
      const hut = `a hut on ${x},${y}, its planks ${-real} m over the water`;
      // A fisher of the hut's, at work on the hut's own tile.
      const footprint = {x, y, side: 1};
      const deck = deckFor([{owner: 0, footprint, jetty}], 0, {
        x: x + 0.5,
        y: y + 0.5,
      });
      if (deck) {
        expect(off, hut).toBeLessThan(NEAR);
        seen++;
      } else {
        // Left only for want of a cast, and it wades as at any bank.
        expect(off, hut).toBeGreaterThan(REACHED);
        high++;
      }
    }
    expect(seen).toBeGreaterThan(100);
    expect(high).toBeGreaterThan(10);
  });

  it('has a cast near it, anywhere from the lowest to the highest', () => {
    const levels = Object.values(CAST_WATER).sort((a, b) => a - b);
    for (let i = 1; i < levels.length; i++) {
      expect(levels[i]! - levels[i - 1]!).toBeLessThanOrEqual(NEAR * 2);
    }
  });
});
