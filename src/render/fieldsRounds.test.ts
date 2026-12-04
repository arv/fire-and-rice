import {describe, expect, it} from 'vitest';
import {
  HARBOUR_ROUND,
  HARBOUR_YARD,
} from '../../tools/art/designs/buildings/harbour.ts';
import {
  TEA_HEDGE,
  TEA_ROUND,
  TEA_ROWS,
} from '../../tools/art/designs/buildings/teaPlantation.ts';
import {
  METRES_PER_TILE,
  type WorkPlace,
} from '../../tools/art/recipes/types.ts';
import {doorTile, type Facing} from '../sim/footprint.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {seaSide} from '../sim/sea.ts';
import {HARBOUR_WORKS, PLUCK} from './art/workClipsFields.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {heading, onJetty} from './jetty.ts';
import {nextStep, onDeck, type Place} from './jettyWalk.ts';
import {fitPier} from './pier.ts';
import {HAILING, hailingSpot, pierDeck, pierOf} from './pierWalk.ts';
import type {Post} from './postSpot.ts';

/** How far a point is from the middle line of the nearest tea hedge, in
 * metres; past a hedge's cut end it is not beside that hedge at all. */
function fromHedge(x: number, z: number): number {
  let best = Infinity;
  for (const line of TEA_ROWS) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1]!;
      const [bx, bz] = line[i]!;
      const long = (bx - ax) ** 2 + (bz - az) ** 2;
      const t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / long;
      if (t < 0 || t > 1) continue;
      best = Math.min(
        best,
        Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t),
      );
    }
  }
  return best;
}

/** The way a place faces, as a step in metres. */
const ahead = ({face}: WorkPlace): [number, number] => [
  Math.sin((face * Math.PI) / 180),
  Math.cos((face * Math.PI) / 180),
];

describe("the tea picker's round", () => {
  /** The middle of the door tile, in the model's metres. */
  const door = (() => {
    const side = 2;
    const tile = doorTile({x: 0, y: 0, side}, 0);
    return {
      x: (tile.x + 0.5 - side / 2) * METRES_PER_TILE,
      z: (tile.y + 0.5 - side / 2) * METRES_PER_TILE,
    };
  })();

  it('stands in the earth between the hedges, not in them', () => {
    for (const place of TEA_ROUND) {
      expect(fromHedge(place.x, place.z)).toBeGreaterThan(
        TEA_HEDGE.width / 2 + 0.15,
      );
    }
  });

  it('puts the hands on the top of a hedge at every place', () => {
    for (const place of TEA_ROUND) {
      const [dx, dz] = ahead(place);
      expect(
        fromHedge(place.x + dx * PLUCK.reach, place.z + dz * PLUCK.reach),
      ).toBeLessThan(TEA_HEDGE.width / 2 - 0.05);
    }
  });

  it('walks in from the door and from place to place without crossing a hedge', () => {
    const stops = [door, ...TEA_ROUND, TEA_ROUND[0]!];
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1]!;
      const b = stops[i]!;
      for (let t = 0; t <= 1; t += 0.02) {
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        expect(fromHedge(x, z), `leg ${i} at ${t}`).toBeGreaterThan(
          TEA_HEDGE.width / 2 + 0.1,
        );
      }
    }
  });
});

describe("the harbour master's round", () => {
  const [tally, hail] = HARBOUR_ROUND as [WorkPlace, WorkPlace];

  it('counts the cargo from the yard, facing it, clear of it and of the wall', () => {
    expect(HARBOUR_WORKS[tally.work ?? 0]).toBe('tally');
    expect(tally.z).toBeGreaterThan(HARBOUR_YARD.front + 0.8);
    const [dx, dz] = ahead(tally);
    for (const [x, , z] of HARBOUR_YARD.cargo) {
      const to = [x - tally.x, z - tally.z] as const;
      const far = Math.hypot(...to);
      expect(far).toBeGreaterThan(1.2);
      expect(far).toBeLessThan(3);
      // Within the sweep of the pointing.
      expect((to[0] * dx + to[1] * dz) / far).toBeGreaterThan(0.8);
    }
  });

  it('hails from the seaward edge of the yard where there is no pier', () => {
    expect(hail.work).toBe(HAILING);
    expect(hail.face).toBe(0);
    expect(hail.z).toBeGreaterThan(HARBOUR_YARD.front + 2);
    expect(Math.abs(hail.z)).toBeLessThan(6);
  });
});

describe('a harbour master on the pier', () => {
  const SIZE = 24;
  const HARBOUR = {x: 10, y: 10, side: 3};
  const post = (facing: Facing): Post => ({
    ...HARBOUR,
    facing,
    floor: 0.1,
    turn: 0,
    worker: 0,
    marks: [],
  });

  /** Land with sea beyond a straight shore, two tiles from the harbour's
   * middle tile. */
  function coast(dx: number, dz: number): MapView {
    const terrain = new Uint8Array(SIZE * SIZE).fill(Terrain.flat);
    const height = new Float32Array(SIZE * SIZE).fill(0.1);
    const sea = new Uint8Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if ((x - 11) * dx + (y - 11) * dz <= 1) continue;
        terrain[y * SIZE + x] = Terrain.water;
        height[y * SIZE + x] = -0.6;
        sea[y * SIZE + x] = 1;
      }
    }
    return {size: SIZE, terrain, height, sea} as unknown as MapView;
  }

  it.each([
    ['north', 0, -1],
    ['east', 1, 0],
    ['south', 0, 1],
    ['west', -1, 0],
  ] as const)(
    'hails from out on the planks, looking out to the %s',
    (_, dx, dz) => {
      const map = coast(dx, dz);
      const side = seaSide(map, HARBOUR) as Facing;
      const pier = fitPier(map, HARBOUR, side)!;
      expect(pierOf([pier], post(side))).toBe(pier);
      expect(pierOf([pier], {...post(side), x: 2, y: 2})).toBeNull();

      const spot = hailingSpot(pier);
      const {jetty} = pierDeck(pier, post(side), 0);
      expect(onDeck(jetty, spot)).toBe(true);
      expect(spot.work).toBe(HAILING);
      // Over water, short of the end, and looking the way the pier runs.
      expect(heightAt(map, spot.x, spot.y)).toBeLessThan(WATER_SURFACE);
      const end = onJetty(pier.line, pier.line.length);
      expect(Math.hypot(end.x - spot.x, end.z - spot.y)).toBeGreaterThan(0.5);
      expect(heading(spot.heading).x).toBeCloseTo(dx);
      expect(heading(spot.heading).z).toBeCloseTo(dz);

      // From the yard it gets there by the landward end, never over the side.
      let at: Place = {x: HARBOUR.x + 0.4, y: HARBOUR.y + 2.4};
      let boarded = false;
      for (let i = 0; i < 2000; i++) {
        const next = nextStep(jetty, at, spot);
        const gap = Math.hypot(next.x - at.x, next.y - at.y);
        if (gap < 1e-6) break;
        const share = Math.min(1, 0.02 / gap);
        const was = onDeck(jetty, at);
        at = {
          x: at.x + (next.x - at.x) * share,
          y: at.y + (next.y - at.y) * share,
        };
        if (!was && onDeck(jetty, at)) {
          boarded = true;
          const step = onJetty(jetty, 0);
          expect(Math.hypot(at.x - step.x, at.y - step.z)).toBeLessThan(0.3);
        }
      }
      expect(boarded).toBe(true);
      expect(Math.hypot(at.x - spot.x, at.y - spot.y)).toBeLessThan(0.03);
    },
  );
});
