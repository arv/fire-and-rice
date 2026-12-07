import {describe, expect, it} from 'vitest';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import {random} from './paintKit.ts';
import {PATH_TEXELS, PathPaint} from './pathPaint.ts';
import {
  ribbonCover,
  ribbonDistance,
  TRAIL_HALF,
  trailSpot,
  type PathMap,
} from './pathRibbon.ts';

const SIZE = 24;

type Trodden = readonly [x: number, y: number];

function mapWith(
  tiles: readonly Trodden[],
  level: number = PathLevel.trail,
): PathMap {
  const pathLevel = new Uint8Array(SIZE * SIZE);
  for (const [x, y] of tiles) {
    pathLevel[y * SIZE + x] = level;
  }
  return {size: SIZE, pathLevel};
}

/** A straight east-west run of trail through y = 10. */
const lane = mapWith([8, 9, 10, 11, 12].map(x => [x, 10] as const));

describe('path ribbons', () => {
  it('runs down the middle of a lane, not over the whole tile', () => {
    expect(ribbonDistance(lane, 10, 10.5)).toBeLessThan(1e-6);
    // The tile's own corner stays grass.
    expect(ribbonDistance(lane, 10.05, 10.05)).toBeGreaterThan(TRAIL_HALF);
  });

  it('joins neighbors with no gap at the shared edge', () => {
    for (let x = 8.5; x <= 12.5; x += 0.1) {
      expect(ribbonDistance(lane, x, 10.5)).toBeLessThan(1e-6);
    }
  });

  it('rounds off a dead end rather than squaring it', () => {
    expect(ribbonDistance(lane, 12.5 + TRAIL_HALF * 0.4, 10.5)).toBeLessThan(
      TRAIL_HALF,
    );
    expect(ribbonDistance(lane, 13.9, 10.5)).toBeGreaterThan(TRAIL_HALF);
  });

  it('threads diagonal steps', () => {
    const slant = mapWith([
      [4, 4],
      [5, 5],
    ]);
    expect(ribbonDistance(slant, 5, 5)).toBeLessThan(1e-6);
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
    expect(ribbonDistance(corner, 6.375, 5.625)).toBeLessThan(1e-6);
    // Nothing runs straight from the tile before the corner to the one after.
    expect(ribbonDistance(corner, 6, 6)).toBeGreaterThan(0.3);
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
      expect(ribbonDistance(stair, 5.5 + t, 5 + t)).toBeLessThan(1e-6);
    }
  });

  it('goes round a trodden square, and only scuffs its middle', () => {
    const patch = mapWith([
      [4, 4],
      [5, 4],
      [4, 5],
      [5, 5],
    ]);
    expect(ribbonDistance(patch, 5, 5)).toBeGreaterThan(TRAIL_HALF);
    // The cover drifts, so take the most and the mean round the shared corner.
    let most = 0;
    let sum = 0;
    for (let dy = -0.2; dy < 0.25; dy += 0.1) {
      for (let dx = -0.2; dx < 0.25; dx += 0.1) {
        const cover = ribbonCover(patch, 5 + dx, 5 + dy);
        most = Math.max(most, cover);
        sum += cover;
      }
    }
    expect(sum / 25).toBeGreaterThan(0.15);
    expect(sum / 25).toBeLessThan(0.75);
    expect(most).toBeLessThanOrEqual(1);
  });

  it('covers the middle of a lane and not the ground far off it', () => {
    // The wobble moves the track about, so take the most across the middle
    // of the lane, and judge the grass well away.
    let most = 0;
    for (let z = 10.2; z < 10.85; z += 0.05) {
      most = Math.max(most, ribbonCover(lane, 10.5, z));
    }
    expect(most).toBeGreaterThan(0.9);
    expect(ribbonCover(lane, 10.5, 12.5)).toBe(0);
  });
});

describe('how worn a path is', () => {
  const run = Array.from({length: 12}, (_, n) => [6 + n, 10] as const);
  /** The cover over a strip across the lane, summed along it: how much
   * earth shows. The wobble evens out over the run. */
  const earth = (level: number): number => {
    const map = mapWith(run, level);
    let sum = 0;
    for (let x = 8; x < 16; x += 0.25) {
      for (let z = 9.8; z < 11.2; z += 0.05) sum += ribbonCover(map, x, z);
    }
    return sum;
  };

  it('shows: a faint track thin and hardly bare, a beaten trail widest', () => {
    const faint = earth(PathLevel.faint);
    const trail = earth(PathLevel.trail);
    const beaten = earth(PathLevel.beaten);
    expect(faint).toBeGreaterThan(0);
    expect(faint).toBeLessThan(trail * 0.3);
    expect(beaten).toBeGreaterThan(trail * 1.1);
    // Still a narrow track: Erik's "sized to the people".
    expect(beaten).toBeLessThan(trail * 1.5);
  });

  it('never bares a faint track to the earth', () => {
    const map = mapWith(run, PathLevel.faint);
    for (let z = 10.2; z < 10.85; z += 0.05) {
      expect(ribbonCover(map, 10.5, z)).toBeLessThanOrEqual(0.35);
    }
  });

  it('eases the width from a trail into a beaten stretch', () => {
    const map = mapWith(run);
    for (const [x, y] of run.slice(6)) {
      map.pathLevel[y * SIZE + x] = PathLevel.beaten;
    }
    // Twice as far off the middle as a trail's shoulder reaches is bare
    // only on the beaten side, and the edge between is neither.
    const wide = (x: number): number => {
      let sum = 0;
      for (let dx = -0.4; dx <= 0.4; dx += 0.1) {
        sum += ribbonCover(map, x + dx, 10.5 + 0.27);
        sum += ribbonCover(map, x + dx, 10.5 - 0.27);
      }
      return sum;
    };
    expect(wide(8.5)).toBeLessThan(wide(12));
    expect(wide(12)).toBeLessThan(wide(15.5));
  });
});

describe('where a walker keeps to a path', () => {
  it('is the middle of the track as it is painted, on a slant too', () => {
    const stair: Trodden[] = [];
    for (let n = 0; n < 8; n++) stair.push([4 + n, 4 + n], [5 + n, 4 + n]);
    const bent: Trodden[] = [
      ...Array.from({length: 6}, (_, n) => [3 + n, 16] as const),
      ...Array.from({length: 6}, (_, n) => [9 + n, 17 + n] as const),
    ];
    for (const tiles of [stair, bent]) {
      const map = mapWith(tiles);
      const lines = new Map();
      for (let i = 1; i < tiles.length - 1; i++) {
        const [x, y] = tiles[i]!;
        const [nextX, nextY] = tiles[i + 1]!;
        // The sim has the walker at the middle of each tile, on its way to
        // the next.
        const spot = trailSpot(
          map,
          x + 0.5,
          y + 0.5,
          nextX - x,
          nextY - y,
          lines,
        )!;
        expect(spot).not.toBeNull();
        expect(ribbonCover(map, spot.x, spot.y)).toBeGreaterThan(0.99);
        // Not far from where the sim has it.
        expect(Math.hypot(spot.x - x - 0.5, spot.y - y - 0.5)).toBeLessThan(
          0.55,
        );
      }
    }
  });

  it('is nowhere on open ground', () => {
    expect(trailSpot(lane, 10.5, 12.5, 1, 0, new Map())).toBeNull();
  });

  it('is beside the walker, on a track that goes its way', () => {
    const lines = new Map();
    // East along the lane, a little to one side of its middle.
    const spot = trailSpot(lane, 10.3, 10.6, 1, 0, lines)!;
    expect(spot).not.toBeNull();
    expect(ribbonCover(lane, spot.x, spot.y)).toBeGreaterThan(0.99);
    // Coming on to it at a slant, as down a stair.
    expect(trailSpot(lane, 10.3, 10.7, 1, -1, lines)).not.toBeNull();
  });

  it('is nowhere on a track the walker crosses', () => {
    const lines = new Map();
    // South over the lane: the track is before it, and then behind it.
    for (const z of [10.1, 10.3, 10.45, 10.55, 10.7, 10.9]) {
      expect(trailSpot(lane, 10.5, z, 0, 1, lines)).toBeNull();
    }
  });

  it('is nowhere before a track begins or past its end', () => {
    const lines = new Map();
    // The lane ends at the middle of the tile (12, 10).
    for (const x of [12.55, 12.7, 12.9]) {
      // East, off its end, and west, on to it.
      expect(trailSpot(lane, x, 10.5, 1, 0, lines)).toBeNull();
      expect(trailSpot(lane, x, 10.5, -1, 0, lines)).toBeNull();
    }
    expect(trailSpot(lane, 12.3, 10.5, 1, 0, lines)).not.toBeNull();
  });

  it('is nowhere on a lone worn tile, which is no track', () => {
    const dot = mapWith([[10, 10]]);
    const lines = new Map();
    for (const [x, z] of [
      [10.2, 10.5],
      [10.5, 10.5],
      [10.8, 10.5],
      // Passing a little to one side of its middle.
      [10.45, 10.6],
      [10.5, 10.6],
    ] as const) {
      expect(trailSpot(dot, x, z, 1, 0, lines)).toBeNull();
    }
  });

  it('parts a fork in curves, with every way out joined to the others', () => {
    // A T: a lane, and a branch south from its middle.
    const fork = mapWith([
      ...[8, 9, 10, 11, 12].map(x => [x, 10] as const),
      [10, 11],
      [10, 12],
    ]);
    // From the branch a curve leads each way along the lane, inside the
    // square corner a spoke from the tile's middle would turn.
    expect(ribbonDistance(fork, 10.5 + 0.18, 10.5 + 0.18)).toBeLessThan(0.1);
    expect(ribbonDistance(fork, 10.5 - 0.18, 10.5 + 0.18)).toBeLessThan(0.1);
    // And the lane still runs straight through.
    expect(ribbonDistance(fork, 10.5, 10.5)).toBeLessThan(1e-6);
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

  const route: Trodden[] = [
    [3, 3],
    [4, 4],
    [5, 4],
    [6, 4],
    [7, 5],
    [7, 6],
    [8, 6],
    [8, 7],
    [14, 14],
    [15, 14],
  ];

  it('paints trails in red', () => {
    const paint = new PathPaint(mapWith(route));
    const red = (x: number, y: number): number => {
      const side = SIZE * PATH_TEXELS;
      const at =
        Math.floor(y * PATH_TEXELS) * side + Math.floor(x * PATH_TEXELS);
      return paint.pixels[at * 4]!;
    };
    // Off the track's middle the cover is already fading.
    expect(red(5.5, 4.5)).toBeGreaterThan(170);
    expect(red(20.5, 3.5)).toBe(0);
  });

  it('repainted tile by tile matches one painted afresh', () => {
    const map = mapWith([]);
    const paint = new PathPaint(map);
    // Laid one at a time, as trails wear in, then some grown over again.
    for (const [x, y] of route) {
      map.pathLevel[y * SIZE + x] = PathLevel.trail;
      paint.repaint([y * SIZE + x]);
      // Long enough for the change to have worn in.
      paint.step(1e6);
    }
    expect(paint.pixels).toEqual(new PathPaint(map).pixels);
    for (const [x, y] of route.slice(2, 6)) {
      map.pathLevel[y * SIZE + x] = PathLevel.none;
      paint.repaint([y * SIZE + x]);
      // Long enough for the change to have worn in.
      paint.step(1e6);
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
      // Long enough for the change to have worn in.
      paint.step(1e6);
      const fresh = new PathPaint(map).pixels;
      if (!paint.pixels.every((v, at) => v === fresh[at])) wrong.push(i);
    }
    expect(wrong).toEqual([]);
  });

  it('repaints a stair that a change three tiles off bends', () => {
    // Found by search: laying (10, 8) moves paint on a tile three away.
    const map = mapWith([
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
    ]);
    const paint = new PathPaint(map);
    const idx = 8 * SIZE + 10;
    map.pathLevel[idx] = PathLevel.trail;
    paint.repaint([idx]);
    // Long enough for the change to have worn in.
    paint.step(1e6);
    expect(paint.pixels).toEqual(new PathPaint(map).pixels);
  });
});

describe('how busy the ground is', () => {
  const green = (paint: PathPaint, x: number, y: number): number => {
    const side = SIZE * PATH_TEXELS;
    const at = Math.floor(y * PATH_TEXELS) * side + Math.floor(x * PATH_TEXELS);
    return paint.pixels[at * 4 + 1]!;
  };

  it('is quiet on a lone trail and busy where many meet', () => {
    expect(green(new PathPaint(lane), 10.5, 10.5)).toBeLessThan(30);
    // A grid of trails, a square of four tiles apart.
    const grid: Trodden[] = [];
    for (let y = 6; y <= 14; y++) {
      for (let x = 6; x <= 14; x++) {
        if (x % 2 === 0 || y % 2 === 0) grid.push([x, y]);
      }
    }
    expect(green(new PathPaint(mapWith(grid)), 10.5, 10.5)).toBeGreaterThan(
      100,
    );
  });

  it('follows a busy yard, and leaves a quiet one', () => {
    const paint = new PathPaint(mapWith([]));
    paint.setYards([
      {x: 3, y: 3, side: 3, busy: 1},
      {x: 14, y: 14, side: 3},
    ]);
    expect(green(paint, 4.5, 4.5)).toBe(255);
    expect(green(paint, 15.5, 15.5)).toBe(0);
    // A trail painted later keeps the yard's.
    const map = mapWith([]);
    const later = new PathPaint(map);
    later.setYards([{x: 3, y: 3, side: 3, busy: 1}]);
    map.pathLevel[4 * SIZE + 4] = PathLevel.trail;
    later.repaint([4 * SIZE + 4]);
    // Long enough for the change to have worn in.
    later.step(1e6);
    expect(green(later, 4.5, 4.5)).toBe(255);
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

describe('a trail wearing in', () => {
  const red = (paint: PathPaint, x: number, y: number): number =>
    paint.pixels[
      (Math.floor(y * PATH_TEXELS) * SIZE * PATH_TEXELS +
        Math.floor(x * PATH_TEXELS)) *
        4
    ]!;

  it('is there in full on a map that starts with it', () => {
    expect(red(new PathPaint(lane), 10.5, 10.5)).toBeGreaterThan(120);
  });

  it('eases in when the sim wears one, and out when it grows over', () => {
    const map = mapWith([]);
    const paint = new PathPaint(map);
    for (const x of [8, 9, 10, 11, 12]) {
      map.pathLevel[10 * SIZE + x] = PathLevel.trail;
    }
    paint.repaint([8, 9, 10, 11, 12].map(x => 10 * SIZE + x));
    // Not there at once.
    expect(red(paint, 10.5, 10.5)).toBe(0);
    paint.step(2);
    const young = red(paint, 10.5, 10.5);
    expect(young).toBeGreaterThan(0);
    expect(young).toBeLessThan(120);
    for (let i = 0; i < 20; i++) paint.step(2);
    const full = red(paint, 10.5, 10.5);
    expect(full).toBeGreaterThan(120);

    map.pathLevel.fill(PathLevel.none);
    paint.repaint([8, 9, 10, 11, 12].map(x => 10 * SIZE + x));
    expect(red(paint, 10.5, 10.5)).toBe(full);
    paint.step(2);
    expect(red(paint, 10.5, 10.5)).toBeLessThan(full);
    for (let i = 0; i < 30; i++) paint.step(2);
    expect(red(paint, 10.5, 10.5)).toBe(0);
  });
});
