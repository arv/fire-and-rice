import {describe, expect, it} from 'vitest';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import {random} from './paintKit.ts';
import {PATH_TEXELS, PathPaint} from './pathPaint.ts';
import {
  newPerPath,
  ribbonCover,
  ribbonDistances,
  ROAD_HALF,
  TRAIL_HALF,
  type PathMap,
} from './pathRibbon.ts';

const SIZE = 24;

type Paved = readonly [x: number, y: number, level?: number];

function mapWith(tiles: readonly Paved[]): PathMap {
  const pathLevel = new Uint8Array(SIZE * SIZE);
  for (const [x, y, level = PathLevel.trail] of tiles) {
    pathLevel[y * SIZE + x] = level;
  }
  return {size: SIZE, pathLevel};
}

/** How far (x, z) is from the middle of the nearest trail. */
function trailAt(map: PathMap, x: number, z: number): number {
  const out = newPerPath();
  ribbonDistances(map, x, z, out);
  return out.trail;
}

/** A straight east-west run of trail through y = 10. */
const lane = mapWith([8, 9, 10, 11, 12].map(x => [x, 10] as const));

describe('path ribbons', () => {
  it('runs down the middle of a lane, not over the whole tile', () => {
    expect(trailAt(lane, 10, 10.5)).toBeLessThan(1e-6);
    // The tile's own corner stays grass.
    expect(trailAt(lane, 10.05, 10.05)).toBeGreaterThan(TRAIL_HALF);
  });

  it('joins neighbors with no gap at the shared edge', () => {
    for (let x = 8.5; x <= 12.5; x += 0.1) {
      expect(trailAt(lane, x, 10.5)).toBeLessThan(1e-6);
    }
  });

  it('rounds off a dead end rather than squaring it', () => {
    expect(trailAt(lane, 12.5 + TRAIL_HALF * 0.4, 10.5)).toBeLessThan(
      TRAIL_HALF,
    );
    expect(trailAt(lane, 13.9, 10.5)).toBeGreaterThan(TRAIL_HALF);
  });

  it('threads diagonal steps', () => {
    const slant = mapWith([
      [4, 4],
      [5, 5],
    ]);
    expect(trailAt(slant, 5, 5)).toBeLessThan(1e-6);
  });

  it('turns a square corner in a curve, with no short cut across it', () => {
    const corner = mapWith([
      [4, 5],
      [5, 5],
      [6, 5],
      [6, 6],
      [6, 7],
    ]);
    // The curve passes inside the corner tile's center, which it rounds.
    expect(trailAt(corner, 6.375, 5.625)).toBeLessThan(1e-6);
    // Nothing runs straight from the tile before the corner to the one after.
    expect(trailAt(corner, 6, 6)).toBeGreaterThan(0.3);
  });

  it('draws a stair of square steps as a straight slant', () => {
    const stair = mapWith([
      [4, 4],
      [5, 4],
      [5, 5],
      [6, 5],
      [6, 6],
      [7, 6],
      [7, 7],
    ]);
    // The line through the middles of the edges the steps cross.
    for (let t = 0; t <= 2; t += 0.1) {
      expect(trailAt(stair, 5.5 + t, 5 + t)).toBeLessThan(1e-6);
    }
  });

  it('goes round a trodden square, and only scuffs its middle', () => {
    const patch = mapWith([
      [4, 4],
      [5, 4],
      [4, 5],
      [5, 5],
    ]);
    expect(trailAt(patch, 5, 5)).toBeGreaterThan(TRAIL_HALF);
    // The cover drifts, so take the most and the mean round the shared corner.
    const cover = newPerPath();
    let most = 0;
    let sum = 0;
    for (let dy = -0.2; dy < 0.25; dy += 0.1) {
      for (let dx = -0.2; dx < 0.25; dx += 0.1) {
        ribbonCover(patch, 5 + dx, 5 + dy, cover);
        most = Math.max(most, cover.trail);
        sum += cover.trail;
      }
    }
    expect(sum / 25).toBeGreaterThan(0.15);
    expect(sum / 25).toBeLessThan(0.75);
    expect(most).toBeLessThanOrEqual(1);
  });

  it('keeps trails and roads apart so each paints its own width', () => {
    const mixed = mapWith([
      [20, 20],
      [21, 20, PathLevel.road],
    ]);
    const out = newPerPath();
    ribbonDistances(mixed, 20.5, 20.5, out);
    expect(out.trail).toBe(0);
    expect(out.road).toBeGreaterThan(0);
    ribbonDistances(mixed, 21.5, 20.5, out);
    expect(out.road).toBe(0);
    expect(ROAD_HALF).toBeGreaterThan(TRAIL_HALF);
  });

  it('covers the middle of a lane and not the ground far off it', () => {
    // The wobble moves the track about, so take the most across the middle
    // of the lane, and judge the grass well away.
    const cover = newPerPath();
    let most = 0;
    for (let z = 10.2; z < 10.85; z += 0.05) {
      ribbonCover(lane, 10.5, z, cover);
      most = Math.max(most, cover.trail);
    }
    expect(most).toBeGreaterThan(0.9);
    ribbonCover(lane, 10.5, 12.5, cover);
    expect(cover.trail).toBe(0);
  });
});

describe('the picture of the paths', () => {
  it('never breaks a long run, however it wanders and pinches', () => {
    // Lanes right across the map, far enough apart not to touch.
    const rows = [3, 9, 15, 21];
    const paint = new PathPaint(
      mapWith(
        rows.flatMap(y =>
          Array.from({length: SIZE}, (_, x) => [x, y] as const),
        ),
      ),
    );
    const side = SIZE * PATH_TEXELS;
    let weakest = 255;
    for (const row of rows) {
      // Down every column of texels, how red the reddest is.
      for (let u = PATH_TEXELS; u < side - PATH_TEXELS; u++) {
        let most = 0;
        for (
          let v = (row - 1) * PATH_TEXELS;
          v < (row + 2) * PATH_TEXELS;
          v++
        ) {
          most = Math.max(most, paint.pixels[(v * side + u) * 4]!);
        }
        weakest = Math.min(weakest, most);
      }
    }
    expect(weakest).toBeGreaterThan(220);
  });

  const route: Paved[] = [
    [3, 3],
    [4, 4],
    [5, 4],
    [6, 4],
    [7, 5],
    [7, 6],
    [8, 6],
    [8, 7],
    [14, 14, PathLevel.road],
    [15, 14, PathLevel.road],
  ];

  it('paints trails in red and roads in green', () => {
    const paint = new PathPaint(mapWith(route));
    const texel = (x: number, y: number): number[] => {
      const side = SIZE * PATH_TEXELS;
      const at =
        (Math.floor(y * PATH_TEXELS) * side + Math.floor(x * PATH_TEXELS)) * 4;
      return [paint.pixels[at]!, paint.pixels[at + 1]!];
    };
    const [trail, none] = texel(5.5, 4.5);
    // Off the track's middle the cover is already fading.
    expect(trail).toBeGreaterThan(170);
    expect(none).toBe(0);
    const [, road] = texel(15, 14.5);
    expect(road).toBeGreaterThan(170);
    expect(texel(20.5, 3.5)).toEqual([0, 0]);
  });

  it('repainted tile by tile matches one painted afresh', () => {
    const map = mapWith([]);
    const paint = new PathPaint(map);
    // Laid one at a time, as trails wear in, then some grown over again.
    for (const [x, y, level = PathLevel.trail] of route) {
      map.pathLevel[y * SIZE + x] = level;
      paint.repaint([y * SIZE + x]);
    }
    expect(paint.pixels).toEqual(new PathPaint(map).pixels);
    for (const [x, y] of route.slice(2, 6)) {
      map.pathLevel[y * SIZE + x] = PathLevel.none;
      paint.repaint([y * SIZE + x]);
    }
    expect(paint.pixels).toEqual(new PathPaint(map).pixels);
  });

  it('repaints far enough round any change, whatever lies there', () => {
    const next = random(7);
    const map = mapWith([]);
    // A thin tangle in the middle: corners, stairs, forks and patches.
    const somewhere = (): number =>
      (6 + ((next() * 12) | 0)) * SIZE + 6 + ((next() * 12) | 0);
    for (let i = 0; i < 40; i++) map.pathLevel[somewhere()] = PathLevel.trail;
    const paint = new PathPaint(map);
    const wrong: number[] = [];
    for (let i = 0; i < 150; i++) {
      const idx = somewhere();
      map.pathLevel[idx] = map.pathLevel[idx]
        ? PathLevel.none
        : PathLevel.trail;
      paint.repaint([idx]);
      const fresh = new PathPaint(map).pixels;
      if (!paint.pixels.every((v, at) => v === fresh[at])) wrong.push(i);
    }
    expect(wrong).toEqual([]);
  });

  it('repaints a stair that a change three tiles off bends', () => {
    // Found by search: laying (10, 8) moves paint on a tile three away.
    const map = mapWith(
      (
        [
          [8, 6],
          [9, 6],
          [10, 6],
          [10, 7],
          [11, 7],
          [6, 8],
          [11, 8],
          [5, 9],
          [6, 9],
          [8, 9],
          [9, 9],
          [11, 9],
          [5, 10],
          [6, 10],
          [7, 10],
          [8, 10],
          [9, 10],
          [11, 10],
          [6, 11],
          [4, 12],
          [5, 12],
          [6, 12],
          [4, 13],
        ] as const
      ).map(([x, y]) => [x, y, PathLevel.road] as const),
    );
    const paint = new PathPaint(map);
    const idx = 8 * SIZE + 10;
    map.pathLevel[idx] = PathLevel.road;
    paint.repaint([idx]);
    expect(paint.pixels).toEqual(new PathPaint(map).pixels);
  });
});

describe('PathPaint after a lost context', () => {
  it('sends the whole picture again, not the strip last changed', () => {
    const paint = new PathPaint(lane);
    // As three.js does on its first upload.
    paint.texture.onUpdate?.(paint.texture);
    paint.setYards([{x: 2, y: 2, side: 2}]);
    expect(paint.texture.updateRanges.length).toBeGreaterThan(0);
    paint.reupload();
    expect(paint.texture.updateRanges).toHaveLength(0);
    // Until the new texture has been sent whole, later changes may not be
    // sent as strips either.
    paint.setYards([{x: 6, y: 6, side: 2}]);
    expect(paint.texture.updateRanges).toHaveLength(0);
  });
});
