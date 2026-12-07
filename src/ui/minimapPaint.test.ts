import {describe, expect, it} from 'vitest';
import type {BuildingSnap, MapSnapshot} from '../protocol/messages';
import {
  SAB_BYTES,
  SabReader,
  SabWriter,
  type SlotCopy,
  type UnitRow,
} from '../protocol/sabLayout';
import {previewBuilding} from '../protocol/snapshot';
import type {ViewFog} from '../render/viewApi';
import {tileCount, tileIdx} from '../shared/grid';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {blankMap, playMin} from '../sim/map';
import {
  minimapSide,
  paintMinimap,
  PIXELS_PER_TILE,
  tileAt,
  unturned,
  UNKNOWN,
  type MinimapScene,
} from './minimapPaint';

const PLAY = 64;
const map = (): MapSnapshot => blankMap(PLAY);
const ORIGIN = playMin(map());
const SIZE = map().size;

function slot(
  units: {owner: number; x: number; y: number; hpPct?: number}[],
): SlotCopy {
  const buffer = new ArrayBuffer(SAB_BYTES);
  const rows = units.map(
    (u, i) =>
      ({
        id: i + 1,
        maxHp: 1,
        kind: 1,
        action: 0,
        order: 0,
        profession: 0,
        carryGood: 0,
        carryCount: 0,
        rank: 0,
        ammo: 0,
        facing: 0,
        targetDist: 0,
        flags: 0,
        hpPct: 255,
        ...u,
      }) satisfies UnitRow,
  );
  new SabWriter(buffer).publish(rows, 1);
  const reader = new SabReader(buffer);
  reader.poll(0);
  return reader.latest;
}

/** Fog with nothing seen, but for the tiles named. */
function fog(explored: number[] = [], visible: number[] = []): ViewFog {
  const grids = {
    explored: new Uint8Array(tileCount(SIZE)),
    visible: new Uint8Array(tileCount(SIZE)),
  };
  for (const i of [...explored, ...visible]) grids.explored[i] = 1;
  for (const i of visible) grids.visible[i] = 1;
  return {...grids, revision: 1};
}

function paint(scene: Partial<MinimapScene>): Uint8ClampedArray {
  const full: MinimapScene = {
    map: map(),
    viewer: 0,
    fog: null,
    buildings: [],
    units: slot([]),
    ...scene,
  };
  const out = new Uint8ClampedArray(minimapSide(full.map) ** 2 * 4);
  paintMinimap(out, full);
  return out;
}

/** The colour at the middle of a tile given from the play square's corner. */
function at(pixels: Uint8ClampedArray, x: number, y: number): number[] {
  const side = PLAY * PIXELS_PER_TILE;
  const o = (y * PIXELS_PER_TILE * side + x * PIXELS_PER_TILE) * 4;
  return [pixels[o]!, pixels[o + 1]!, pixels[o + 2]!];
}

const tile = (x: number, y: number): number =>
  tileIdx(ORIGIN + x, ORIGIN + y, SIZE);

const rival = (x: number, y: number): BuildingSnap =>
  previewBuilding(9, B.woodcutter, 1, ORIGIN + x, ORIGIN + y);

describe('paintMinimap', () => {
  it('shows ground, nodes and trails', () => {
    const m = map();
    m.terrain[tile(2, 2)] = Terrain.water;
    m.node[tile(3, 2)] = Node.tree;
    m.pathLevel[tile(4, 2)] = PathLevel.trail;
    const pixels = paint({map: m});
    const colours = [1, 2, 3, 4].map(x => at(pixels, x, 2).join());
    expect(new Set(colours).size).toBe(4);
  });

  it('tells the sea from fresh water', () => {
    const m = map();
    for (const x of [1, 2]) m.terrain[tile(x, 1)] = Terrain.water;
    m.sea[tile(2, 1)] = 1;
    const pixels = paint({map: m});
    expect(at(pixels, 1, 1)).not.toEqual(at(pixels, 2, 1));
  });

  it('tells nothing at all about ground never seen', () => {
    const other = map();
    other.terrain.fill(Terrain.water);
    other.sea.fill(1);
    other.node.fill(Node.rock);
    other.pathLevel.fill(PathLevel.trail);
    const dark = paint({
      fog: fog(),
      map: other,
      buildings: [rival(5, 5)],
      units: slot([{owner: 1, x: ORIGIN + 8.5, y: ORIGIN + 8.5}]),
    });
    expect(dark).toEqual(paint({fog: fog()}));
    expect(at(dark, 5, 5)).toEqual([...UNKNOWN]);
  });

  it('leaves ground never seen clear when asked, and still tells nothing', () => {
    const other = map();
    other.terrain.fill(Terrain.water);
    other.node.fill(Node.rock);
    const clear = paint({
      fog: fog(),
      map: other,
      buildings: [rival(5, 5)],
      units: slot([{owner: 1, x: ORIGIN + 8.5, y: ORIGIN + 8.5}]),
      clearUnknown: true,
    });
    expect(clear).toEqual(paint({fog: fog(), clearUnknown: true}));
    expect(clear.every((v, i) => i % 4 !== 3 || v === 0)).toBe(true);
    // Ground seen is painted whole.
    const seen = paint({fog: fog([tile(1, 1)]), clearUnknown: true});
    const o = (PIXELS_PER_TILE * PLAY + 1) * PIXELS_PER_TILE * 4;
    expect(seen[o + 3]).toBe(255);
  });

  it('dims ground that is out of sight', () => {
    const pixels = paint({fog: fog([tile(1, 1)], [tile(2, 1)])});
    const lit = at(paint({}), 2, 1);
    expect(at(pixels, 2, 1)).toEqual(lit);
    expect(at(pixels, 1, 1)[1]!).toBeLessThan(lit[1]!);
    expect(at(pixels, 1, 1)).not.toEqual([...UNKNOWN]);
  });

  it("shows another seat's people only on ground in sight", () => {
    const units = slot([{owner: 1, x: ORIGIN + 8.5, y: ORIGIN + 8.5}]);
    const i = tile(8, 8);
    expect(paint({units, fog: fog([i])})).toEqual(paint({fog: fog([i])}));
    expect(paint({units, fog: fog([], [i])})).not.toEqual(
      paint({fog: fog([], [i])}),
    );
  });

  it("remembers another seat's building once any of it was seen", () => {
    const buildings = [rival(5, 5)];
    const seen = fog([tile(5, 5)]);
    expect(at(paint({buildings, fog: seen}), 5, 5)).toEqual(
      at(paint({buildings}), 5, 5),
    );
    expect(paint({buildings, fog: fog()})).toEqual(paint({fog: fog()}));
  });

  it('always shows its own, and leaves the dead off', () => {
    const mine = [previewBuilding(1, B.woodcutter, 0, ORIGIN + 5, ORIGIN + 5)];
    const units = slot([{owner: 0, x: ORIGIN + 9, y: ORIGIN + 9}]);
    const pixels = paint({buildings: mine, units, fog: fog()});
    expect(at(pixels, 5, 5)).not.toEqual([...UNKNOWN]);
    expect(pixels).not.toEqual(paint({buildings: mine, fog: fog()}));
    const dead = slot([{owner: 0, x: ORIGIN + 9, y: ORIGIN + 9, hpPct: 0}]);
    expect(paint({units: dead})).toEqual(paint({}));
  });
});

describe('a point on the minimap turned into a diamond', () => {
  /** As the minimap draws it: a quarter of a half turn anticlockwise, shrunk
   * to fit its box (Minimap.tsx). */
  const at = (dx: number, dy: number) =>
    unturned(dx, dy, 200, -Math.PI / 4, Math.SQRT1_2);
  const near = (
    got: {across: number; down: number},
    across: number,
    down: number,
  ): void => {
    expect(got.across).toBeCloseTo(across, 9);
    expect(got.down).toBeCloseTo(down, 9);
  };

  it('is the middle at the middle', () => {
    near(at(0, 0), 0.5, 0.5);
  });

  it('has north-east at the top corner and south-west at the bottom', () => {
    near(at(0, -100), 1, 0);
    near(at(0, 100), 0, 1);
  });

  it('has north-west at the left corner and south-east at the right', () => {
    near(at(-100, 0), 0, 0);
    near(at(100, 0), 1, 1);
  });

  it('is the picture as it was when it is not turned', () => {
    near(unturned(-100, 50, 200, 0, 1), 0, 0.75);
  });
});

describe('tileAt', () => {
  it('maps the picture onto the play square, held to its edges', () => {
    const m = map();
    expect(tileAt(m, 0, 0)).toEqual({x: ORIGIN, y: ORIGIN});
    expect(tileAt(m, 0.5, 1)).toEqual({x: ORIGIN + 32, y: ORIGIN + 64});
    expect(tileAt(m, -1, 2)).toEqual({x: ORIGIN, y: ORIGIN + 64});
  });
});

describe('the minimap overlays', () => {
  const scene = (ground: MapSnapshot): MinimapScene => ({
    map: ground,
    viewer: 0,
    fog: null,
    buildings: [],
    units: slot([{owner: 0, x: ORIGIN + 20.5, y: ORIGIN + 20.5}]),
  });
  const pixel = (s: MinimapScene, x: number, y: number): number[] => {
    const side = minimapSide(s.map);
    const out = new Uint8ClampedArray(side * side * 4);
    paintMinimap(out, s);
    const o = (y * PIXELS_PER_TILE * side + x * PIXELS_PER_TILE) * 4;
    return Array.from(out.slice(o, o + 3));
  };
  const grey = ([r, g, b]: number[]): boolean => r === g && g === b;

  it('greys the ground and marks the resources, with no people', () => {
    const ground = map();
    ground.node[tileIdx(ORIGIN + 3, ORIGIN + 3, SIZE)] = Node.ironSand;
    const s: MinimapScene = {...scene(ground), overlay: {kind: 'resources'}};
    expect(pixel(s, 3, 3)).toEqual([0xff, 0x7a, 0x33]);
    expect(grey(pixel(s, 20, 20))).toBe(true);
  });

  it('shows where carriers crowd, warmer for more of them', () => {
    const heat = new Float32Array(tileCount(SIZE));
    heat[tileIdx(ORIGIN + 5, ORIGIN + 5, SIZE)] = 0.1;
    heat[tileIdx(ORIGIN + 15, ORIGIN + 5, SIZE)] = 1;
    const s: MinimapScene = {
      ...scene(map()),
      overlay: {kind: 'traffic', heat},
    };
    const quiet = pixel(s, 5, 5);
    const busy = pixel(s, 15, 5);
    expect(grey(quiet)).toBe(false);
    expect(busy[0]! + busy[1]!).toBeGreaterThan(quiet[0]! + quiet[1]!);
    expect(grey(pixel(s, 40, 40))).toBe(true);
  });
});
