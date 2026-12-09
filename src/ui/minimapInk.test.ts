import {describe, expect, it} from 'vitest';
import type {BuildingSnap, MapSnapshot} from '../protocol/messages';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout';
import {previewBuilding} from '../protocol/snapshot';
import type {ViewFog} from '../render/viewApi';
import {tileCount, tileIdx} from '../shared/grid';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {blankMap, playMin} from '../sim/map';
import {
  BARE,
  brush,
  dab,
  FLAT,
  FOREST,
  FRESH,
  groundKey,
  hash2,
  hatching,
  heatTiles,
  HILL,
  maskOf,
  MOUNTAIN,
  outlines,
  SEA,
  settled,
  sway,
  trailRuns,
  tufts,
  veilTiles,
  washes,
  WET,
} from './minimapInk';
import type {MinimapScene} from './minimapPaint';

const PLAY = 64;
const map = (): MapSnapshot => blankMap(PLAY);
const ORIGIN = playMin(map());
const SIZE = map().size;
/** A tile given from the play square's corner. */
const tile = (x: number, y: number): number =>
  tileIdx(ORIGIN + x, ORIGIN + y, SIZE);

function fog(explored: number[] = [], visible: number[] = []): ViewFog {
  const grids = {
    explored: new Uint8Array(tileCount(SIZE)),
    visible: new Uint8Array(tileCount(SIZE)),
  };
  for (const i of [...explored, ...visible]) grids.explored[i] = 1;
  for (const i of visible) grids.visible[i] = 1;
  return {...grids, revision: 1};
}

function scene(with_: Partial<MinimapScene> = {}): MinimapScene {
  const buffer = new ArrayBuffer(SAB_BYTES);
  new SabWriter(buffer).publish([], 1);
  const reader = new SabReader(buffer);
  reader.poll(0);
  return {
    map: map(),
    viewer: 0,
    fog: null,
    buildings: [],
    units: reader.latest,
    ...with_,
  };
}

const building = (
  type: BuildingSnap['type'],
  x: number,
  y: number,
  owner = 0,
): BuildingSnap => previewBuilding(1, type, owner, ORIGIN + x, ORIGIN + y);

/** A mask from rows of '#' and '.'. */
function grid(...rows: string[]): {mask: Uint8Array; side: number} {
  const side = rows.length;
  return {
    side,
    mask: Uint8Array.from(rows.join(''), c => (c === '#' ? 1 : 0)),
  };
}

/** The area inside a loop of points. */
function areaOf(loop: readonly number[]): number {
  let twice = 0;
  for (let i = 0; i < loop.length; i += 2) {
    const j = (i + 2) % loop.length;
    twice += loop[i]! * loop[j + 1]! - loop[j]! * loop[i + 1]!;
  }
  return Math.abs(twice) / 2;
}

describe('the hand', () => {
  it('is the same at the same place, every time', () => {
    expect(hash2(12, 34, 5)).toBe(hash2(12, 34, 5));
    expect(sway(12, 34, 5, 0.3)).toBe(sway(12, 34, 5, 0.3));
  });

  it('differs from place to place, evenly within its bounds', () => {
    let sum = 0;
    const seen = new Set<number>();
    for (let y = 0; y < 50; y++) {
      for (let x = 0; x < 50; x++) {
        const h = hash2(x, y, 1);
        expect(h).toBeGreaterThanOrEqual(0);
        expect(h).toBeLessThan(1);
        sum += h;
        seen.add(h);
        expect(Math.abs(sway(x, y, 2, 0.25))).toBeLessThanOrEqual(0.25);
      }
    }
    expect(seen.size).toBeGreaterThan(2490);
    expect(sum / 2500).toBeCloseTo(0.5, 1);
    expect(hash2(3, 4, 1)).not.toBe(hash2(3, 4, 2));
    expect(hash2(3, 4, 1)).not.toBe(hash2(4, 3, 1));
  });
});

describe('washes', () => {
  it('gives each kind of ground its wash', () => {
    const m = map();
    m.terrain[tile(1, 0)] = Terrain.wetFlat;
    m.terrain[tile(2, 0)] = Terrain.hillside;
    m.terrain[tile(3, 0)] = Terrain.mountain;
    m.terrain[tile(4, 0)] = Terrain.forest;
    m.terrain[tile(5, 0)] = Terrain.water;
    m.terrain[tile(6, 0)] = Terrain.water;
    m.sea[tile(6, 0)] = 1;
    const wash = washes({map: m, fog: null});
    expect(wash.length).toBe(PLAY * PLAY);
    expect(Array.from(wash.subarray(0, 7))).toEqual([
      FLAT,
      WET,
      HILL,
      MOUNTAIN,
      FOREST,
      FRESH,
      SEA,
    ]);
  });

  it('leaves ground never seen bare, whatever it is', () => {
    const m = map();
    m.terrain[tile(3, 3)] = Terrain.forest;
    m.terrain[tile(4, 3)] = Terrain.forest;
    const wash = washes({map: m, fog: fog([tile(4, 3)])});
    expect(wash[3 * PLAY + 3]).toBe(BARE);
    expect(wash[3 * PLAY + 4]).toBe(FOREST);
    expect(wash.filter(w => w !== BARE).length).toBe(1);
  });

  it('keeps ground out of sight washed: only the veil pales it', () => {
    const m = map();
    const f = fog([tile(1, 1)], [tile(2, 1)]);
    const wash = washes({map: m, fog: f});
    expect(wash[PLAY + 1]).toBe(FLAT);
    expect(wash[PLAY + 2]).toBe(FLAT);
    const veil = new Uint8ClampedArray(PLAY * PLAY * 4);
    veilTiles(veil, {map: m, fog: f});
    const alpha = (x: number, y: number): number =>
      veil[(y * PLAY + x) * 4 + 3]!;
    expect(alpha(1, 1)).toBeGreaterThan(0); // remembered: paled
    expect(alpha(2, 1)).toBe(0); // in sight
    expect(alpha(3, 1)).toBe(0); // never seen: bare paper already
  });
});

describe('settled', () => {
  it('drops a lone tile and fills a lone gap', () => {
    const {mask, side} = grid(
      '#.....',
      '......',
      '..###.',
      '..#.#.',
      '..###.',
      '......',
    );
    const all = new Uint8Array(mask.length).fill(1);
    const out = settled(mask, all, side);
    expect(out[0]).toBe(0);
    expect(out[3 * side + 3]).toBe(1);
  });

  it('never spreads outside what it may cover', () => {
    const {mask, side} = grid('###', '###', '###');
    const within = Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1]);
    expect(settled(mask, within, side)[4]).toBe(0);
  });
});

describe('outlines', () => {
  it('goes once round a region, through the middle of each tile edge', () => {
    const {mask, side} = grid('....', '.##.', '.##.', '....');
    const loops = outlines(mask, side);
    expect(loops.length).toBe(1);
    const loop = loops[0]!;
    expect(loop.length).toBe(8 * 2);
    // The middles of a 2x2 square's edges enclose all but its corners.
    expect(areaOf(loop)).toBe(3.5);
    for (let i = 0; i < loop.length; i += 2) {
      const onEdge = [loop[i]!, loop[i + 1]!].filter(v => v === 1 || v === 3);
      expect(onEdge.length).toBe(1);
    }
  });

  it('has a loop for each region and for each hole', () => {
    const {mask, side} = grid(
      '#####.',
      '#...#.',
      '#...#.',
      '#####.',
      '......',
      '....##',
    );
    const loops = outlines(mask, side);
    expect(loops.length).toBe(3);
    expect(loops.map(l => l.length / 2).sort((a, b) => a - b)).toEqual([
      6, 10, 18,
    ]);
  });

  it('closes every loop where regions touch at a corner', () => {
    const {mask, side} = grid('#.', '.#');
    const loops = outlines(mask, side);
    // Eight edges in all, as one loop or as two.
    expect(loops.reduce((n, l) => n + l.length / 2, 0)).toBe(8);
  });

  it('leaves out what is too small to brush', () => {
    const {mask, side} = grid('#...', '....', '..##', '..##');
    expect(outlines(mask, side, 6).length).toBe(1);
  });

  it('covers the whole square when all of it is in', () => {
    const side = 5;
    const loops = outlines(new Uint8Array(side * side).fill(1), side);
    expect(loops.length).toBe(1);
    expect(loops[0]!.length / 2).toBe(side * 4);
  });
});

describe('brush', () => {
  function drawn(loop: number[], wobble: number): number[][] {
    const out: number[][] = [];
    brush(
      {
        moveTo: (x, y) => out.push([x, y]),
        quadraticCurveTo: (cx, cy, x, y) => out.push([cx, cy, x, y]),
        closePath: () => out.push([]),
      },
      loop,
      7,
      wobble,
    );
    return out;
  }
  const square = outlines(grid('....', '.##.', '.##.', '....').mask, 4)[0]!;

  it('draws a closed line that ends where it began', () => {
    const line = drawn(square, 0);
    expect(line.at(-1)).toEqual([]);
    expect(line.at(-2)!.slice(2)).toEqual(line[0]);
    expect(line.length).toBe(1 + 8 + 1);
  });

  it('keeps every point within the wobble of where the edge is', () => {
    const still = drawn(square, 0);
    const moved = drawn(square, 0.2);
    expect(moved).not.toEqual(still);
    for (let i = 1; i < still.length - 1; i++) {
      expect(Math.abs(moved[i]![0]! - still[i]![0]!)).toBeLessThanOrEqual(0.2);
      expect(Math.abs(moved[i]![1]! - still[i]![1]!)).toBeLessThanOrEqual(0.2);
    }
  });

  it('draws the same line every time', () => {
    expect(drawn(square, 0.2)).toEqual(drawn(square, 0.2));
  });

  it('takes every second point of a long loop, and draws no sliver', () => {
    const big = outlines(new Uint8Array(100).fill(1), 10)[0]!;
    expect(drawn(big, 0).length).toBe(1 + 20 + 1);
    expect(drawn([0, 0, 1, 0], 0)).toEqual([]);
  });
});

describe('tufts', () => {
  const forest = (trees: [number, number][]): MapSnapshot => {
    const m = map();
    for (const [x, y] of trees) m.node[tile(x, y)] = Node.tree;
    return m;
  };

  it('draws one for a cell with several trees, on one of them', () => {
    const trees: [number, number][] = [
      [3, 3],
      [4, 3],
      [5, 4],
      [3, 5],
    ];
    const all = tufts({map: forest(trees), fog: null});
    expect(all.length).toBe(1);
    const {x, y, r} = all[0]!;
    expect(
      trees.some(([tx, ty]) => Math.floor(x) === tx && Math.floor(y) === ty),
    ).toBe(true);
    expect(r).toBeGreaterThan(0.4);
    expect(r).toBeLessThan(1.2);
  });

  it('draws far fewer tufts than there are trees', () => {
    const trees: [number, number][] = [];
    for (let y = 0; y < 30; y++) {
      for (let x = 0; x < 30; x++) trees.push([x, y]);
    }
    const all = tufts({map: forest(trees), fog: null});
    expect(all.length).toBe(100);
  });

  it('is bigger where the trees stand closer', () => {
    const thin = tufts({
      map: forest([
        [0, 0],
        [1, 1],
      ]),
      fog: null,
    })[0]!;
    const cell: [number, number][] = [];
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) cell.push([x, y]);
    const dense = tufts({map: forest(cell), fog: null})[0]!;
    expect(dense.r).toBeGreaterThan(thin.r * 1.2);
  });

  it('draws a tree alone in its cell about one time in three', () => {
    const trees: [number, number][] = [];
    for (let y = 1; y < PLAY; y += 3) {
      for (let x = 1; x < PLAY; x += 3) trees.push([x, y]);
    }
    const share = tufts({map: forest(trees), fog: null}).length / trees.length;
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.42);
  });

  it('tells nothing of trees on ground never seen', () => {
    const m = forest([
      [3, 3],
      [4, 3],
      [4, 4],
    ]);
    expect(tufts({map: m, fog: fog()}).length).toBe(0);
    expect(tufts({map: m, fog: fog([tile(3, 3), tile(4, 3)])}).length).toBe(1);
  });

  it('stays where it is while its tree stands', () => {
    const trees: [number, number][] = [
      [3, 3],
      [4, 3],
      [5, 4],
      [3, 5],
    ];
    const before = tufts({map: forest(trees), fog: null})[0]!;
    const at = trees.findIndex(
      ([x, y]) => Math.floor(before.x) === x && Math.floor(before.y) === y,
    );
    const others = trees.filter((_, i) => i !== at).slice(0, 2);
    const after = tufts({map: forest([trees[at]!, ...others]), fog: null})[0]!;
    expect([after.x, after.y]).toEqual([before.x, before.y]);
  });
});

describe('hatching', () => {
  const side = 16;
  const all = (wash: number): Uint8Array =>
    new Uint8Array(side * side).fill(wash);

  it('is only on hills and mountains', () => {
    expect(hatching(all(FLAT), side)).toEqual({hill: [], mountain: []});
    expect(hatching(all(FOREST), side)).toEqual({hill: [], mountain: []});
    const hills = hatching(all(HILL), side);
    expect(hills.mountain).toEqual([]);
    expect(hills.hill.length / 4).toBe((side * side) / 4);
  });

  it('is twice as close on a mountain', () => {
    const peaks = hatching(all(MOUNTAIN), side);
    expect(peaks.hill).toEqual([]);
    expect(peaks.mountain.length / 4).toBe((side * side) / 2);
  });

  it('is short strokes that all lean one way, on their own tiles', () => {
    const wash = all(FLAT);
    wash[5 * side + 8] = HILL;
    wash[5 * side + 9] = HILL;
    wash[5 * side + 10] = HILL;
    wash[5 * side + 11] = HILL;
    const {hill} = hatching(wash, side);
    expect(hill.length).toBe(4);
    const [x0, y0, x1, y1] = hill as [number, number, number, number];
    expect(x1).toBeGreaterThan(x0);
    expect(y1).toBeLessThan(y0);
    expect(Math.hypot(x1 - x0, y1 - y0)).toBeLessThan(2);
    expect((y0 + y1) / 2).toBeGreaterThan(5);
    expect((y0 + y1) / 2).toBeLessThan(6);
    for (const stroke of [hatching(all(HILL), side).hill]) {
      for (let i = 0; i < stroke.length; i += 4) {
        expect(stroke[i + 2]!).toBeGreaterThan(stroke[i]!);
        expect(stroke[i + 3]!).toBeLessThan(stroke[i + 1]!);
      }
    }
  });

  it('is the same every time', () => {
    expect(hatching(all(HILL), side)).toEqual(hatching(all(HILL), side));
  });
});

describe('trailRuns', () => {
  const trail = (tiles: [number, number][]): MapSnapshot => {
    const m = map();
    for (const [x, y] of tiles) m.pathLevel[tile(x, y)] = PathLevel.trail;
    return m;
  };

  it('is one line along a straight trail, through the tiles’ middles', () => {
    const m = trail([
      [2, 5],
      [3, 5],
      [4, 5],
      [5, 5],
    ]);
    expect(trailRuns({map: m, fog: null})).toEqual([2.5, 5.5, 5.5, 5.5]);
  });

  it('turns a corner as two lines that meet', () => {
    const m = trail([
      [2, 5],
      [3, 5],
      [3, 6],
      [3, 7],
    ]);
    const runs = trailRuns({map: m, fog: null});
    expect(runs.length).toBe(8);
    expect(runs).toEqual([2.5, 5.5, 3.5, 5.5, 3.5, 5.5, 3.5, 7.5]);
  });

  it('goes corner to corner only where no tile beside joins them', () => {
    const steps = trail([
      [2, 2],
      [3, 3],
      [4, 4],
    ]);
    expect(trailRuns({map: steps, fog: null})).toEqual([2.5, 2.5, 4.5, 4.5]);
    const back = trail([
      [4, 2],
      [3, 3],
    ]);
    expect(trailRuns({map: back, fog: null})).toEqual([4.5, 2.5, 3.5, 3.5]);
    const joined = trail([
      [2, 2],
      [3, 2],
      [3, 3],
    ]);
    expect(trailRuns({map: joined, fog: null}).length).toBe(8);
  });

  it('marks a trail tile alone as a dot', () => {
    const [x0, y0, x1, y1] = trailRuns({map: trail([[7, 7]]), fog: null});
    expect(y0).toBe(7.5);
    expect(y1).toBe(7.5);
    expect(x1! - x0!).toBeGreaterThan(0);
    expect(x1! - x0!).toBeLessThan(0.2);
  });

  it('stops where the ground was never seen', () => {
    const m = trail([
      [2, 5],
      [3, 5],
      [4, 5],
    ]);
    expect(trailRuns({map: m, fog: fog([tile(2, 5), tile(3, 5)])})).toEqual([
      2.5, 5.5, 3.5, 5.5,
    ]);
  });
});

describe('dab', () => {
  const f = {x: 10, y: 20, side: 2};

  it('is a square about the footprint, a little off true', () => {
    const c = dab(f, 77, 1.5);
    expect(c.length).toBe(8);
    for (let i = 0; i < 8; i += 2) {
      expect(
        Math.abs(Math.hypot(c[i]! - 11, c[i + 1]! - 21) - 1.33),
      ).toBeLessThan(0.3);
    }
    expect(c).not.toEqual([10, 20, 12, 20, 12, 22, 10, 22]);
  });

  it('is the same for the same building, and not for another', () => {
    expect(dab(f, 77, 1.5)).toEqual(dab(f, 77, 1.5));
    expect(dab(f, 78, 1.5)).not.toEqual(dab(f, 77, 1.5));
  });

  it('is big enough to read however small the building', () => {
    const c = dab({x: 0, y: 0, side: 1}, 3, 1.5);
    const across = Math.hypot(c[2]! - c[0]!, c[3]! - c[1]!);
    expect(across).toBeGreaterThan(1.2);
  });
});

describe('groundKey', () => {
  it('holds while only people and roofs change', () => {
    const m = map();
    const before = groundKey(scene({map: m}));
    expect(
      groundKey(scene({map: m, buildings: [building(B.woodcutter, 5, 5)]})),
    ).toBe(before);
  });

  it('changes when a tree falls, a trail is worn or a field laid out', () => {
    const m = map();
    m.node[tile(4, 4)] = Node.tree;
    const before = groundKey(scene({map: m}));
    m.node[tile(4, 4)] = Node.none;
    const felled = groundKey(scene({map: m}));
    expect(felled).not.toBe(before);
    m.pathLevel[tile(6, 6)] = PathLevel.trail;
    const worn = groundKey(scene({map: m}));
    expect(worn).not.toBe(felled);
    expect(
      groundKey(scene({map: m, buildings: [building(B.ricePaddy, 9, 9)]})),
    ).not.toBe(worn);
  });

  it('changes when ground is seen for the first time, not when it leaves sight', () => {
    const m = map();
    const dark = groundKey(scene({map: m, fog: fog([tile(1, 1)])}));
    expect(
      groundKey(scene({map: m, fog: fog([tile(1, 1), tile(2, 1)])})),
    ).not.toBe(dark);
    expect(groundKey(scene({map: m, fog: fog([], [tile(1, 1)])}))).toBe(dark);
  });

  it('ignores what changes on ground never seen', () => {
    const m = map();
    const f = fog([tile(1, 1)]);
    const before = groundKey(scene({map: m, fog: f}));
    m.node[tile(30, 30)] = Node.tree;
    expect(groundKey(scene({map: m, fog: f}))).toBe(before);
  });
});

describe('heatTiles', () => {
  it('inks where carriers crowd, darker for more, and spills a tile', () => {
    const m = map();
    const heat = new Float32Array(tileCount(SIZE));
    heat[tile(10, 10)] = 0.05;
    heat[tile(20, 10)] = 1;
    const out = new Uint8ClampedArray(PLAY * PLAY * 4);
    heatTiles(out, {map: m, fog: null}, heat);
    const at = (x: number, y: number): number[] =>
      Array.from(out.subarray((y * PLAY + x) * 4, (y * PLAY + x) * 4 + 4));
    const light = (c: number[]): number => c[0]! + c[1]! + c[2]!;
    expect(at(10, 10)[3]).toBe(255);
    expect(at(20, 10)[3]).toBe(255);
    expect(light(at(20, 10))).toBeLessThan(light(at(10, 10)));
    expect(at(21, 10)[3]).toBe(255);
    expect(light(at(21, 10))).toBeGreaterThan(light(at(20, 10)));
    expect(at(30, 30)[3]).toBe(0);
  });

  it('tells nothing of ground never seen', () => {
    const m = map();
    const heat = new Float32Array(tileCount(SIZE));
    heat[tile(10, 10)] = 1;
    const out = new Uint8ClampedArray(PLAY * PLAY * 4);
    heatTiles(out, {map: m, fog: fog()}, heat);
    expect(out.some(v => v !== 0)).toBe(false);
  });
});

describe('maskOf', () => {
  it('picks out the tiles a test names', () => {
    const wash = Uint8Array.from([BARE, SEA, FLAT, HILL]);
    expect([...maskOf(wash, w => w >= FLAT)]).toEqual([0, 0, 1, 1]);
  });
});
