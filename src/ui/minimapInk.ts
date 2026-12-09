/**
 * The minimap of the painted scroll (viewSettings.ts, `look`): the same map
 * as minimapPaint.ts paints, by the same rules of what may show, drawn as
 * ink and wash on paper.
 *
 * Two layers. The ground (washes, the inked coast, hatching, tree tufts,
 * trails, fields and the resources overlay) is kept on a canvas of its own
 * and drawn again only when what it shows has changed, and then no more
 * than once in BASE_MS. Over a copy of it, each time the minimap is
 * painted: what is out of sight now, paled; the traffic overlay; roofs and
 * people.
 *
 * Everything that makes a line look drawn by hand comes from the tile it is
 * on (hash2), so that it is the same every time and nothing shimmers. All
 * of it lies flat on the map: the minimap turns with the camera, and a mark
 * that stood upright would have to be drawn again at every turn.
 */
import type {BuildingSnap} from '../protocol/messages';
import {auxByte} from '../protocol/sabLayout';
import {tileIdx} from '../shared/grid';
import {buildingDef} from '../sim/defs/buildings';
import {footprintOf} from '../sim/footprint';
import * as State from '../sim/ids/buildingStateEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import * as UnitType from '../sim/ids/unitTypeIdEnum.ts';
import {playMin} from '../sim/map';
import {buildingShows, personShows, type MinimapScene} from './minimapPaint';

export const PAPER = '#ebdcb9';
export const INK = '#1d1915';
const HALO = '#f4ead2';
const VERMILION = '#b3341d';

/** The seats' colours as inks, by seat id as SEAT_COLOURS is: the clan's
 * blue, vermilion, murasaki and a dark gold. */
export const SEAT_INKS: readonly string[] = [
  '#27375a',
  VERMILION,
  '#6a3f86',
  '#96690f',
];

/** The resources overlay's marks on paper, by node. */
export const INK_RESOURCES: Readonly<Record<number, string>> = {
  [Node.tree]: '#3d7a2c',
  [Node.rock]: '#4d4a47',
  [Node.ironSand]: '#b0481c',
  [Node.sulfurVent]: '#c79a0a',
  [Node.fish]: '#2377ad',
};

/** The traffic overlay's colours on paper, for HEAT_STEPS' steps: more ink
 * for more carriers. */
export const INK_HEAT: readonly string[] = [
  '#e3b592',
  '#dc9068',
  '#cf6340',
  VERMILION,
  '#5e1a10',
];
/** HEAT_STEPS' thresholds and spill (minimapPaint.ts). */
const HEAT_FROM = [0.012, 0.04, 0.12, 0.3, 0.7];
const HEAT_SPILL = 0.5;

/** The ground is drawn again no sooner than this after the last time. */
export const BASE_MS = 1000;

// ——— What is where ———

/** A number in [0, 1) that is always the same for the same place. */
export function hash2(x: number, y: number, salt = 0): number {
  let h =
    Math.imul(x | 0, 0x27d4eb2d) ^
    Math.imul(y | 0, 0x165667b1) ^
    Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A hand's unsteadiness at a place: within `amount` either way. */
export function sway(
  x: number,
  y: number,
  salt: number,
  amount: number,
): number {
  return (hash2(x, y, salt) * 2 - 1) * amount;
}

/** What a tile of the play square is washed with. */
export const BARE = 0;
export const SEA = 1;
export const FRESH = 2;
export const FLAT = 3;
export const WET = 4;
export const HILL = 5;
export const MOUNTAIN = 6;
export const FOREST = 7;

const WASH_OF: Readonly<Record<number, number>> = {
  [Terrain.flat]: FLAT,
  [Terrain.wetFlat]: WET,
  [Terrain.hillside]: HILL,
  [Terrain.mountain]: MOUNTAIN,
  [Terrain.forest]: FOREST,
};

type Ground = Pick<MinimapScene, 'map' | 'fog'>;

/** The wash of every tile of the play square, row by row from its corner.
 * Ground never seen is bare paper. */
export function washes({map, fog}: Ground): Uint8Array {
  const {play, size} = map;
  const origin = playMin(map);
  const out = new Uint8Array(play * play);
  for (let y = 0; y < play; y++) {
    for (let x = 0; x < play; x++) {
      const i = tileIdx(x + origin, y + origin, size);
      if (fog && !fog.explored[i]) continue;
      const terrain = map.terrain[i]!;
      out[y * play + x] =
        terrain === Terrain.water
          ? map.sea[i]
            ? SEA
            : FRESH
          : (WASH_OF[terrain] ?? FLAT);
    }
  }
  return out;
}

/** The tiles a test picks out, 1 each. */
export function maskOf(
  wash: Uint8Array,
  test: (wash: number) => boolean,
): Uint8Array {
  const out = new Uint8Array(wash.length);
  for (let i = 0; i < wash.length; i++) if (test(wash[i]!)) out[i] = 1;
  return out;
}

/** A mask with its speckle taken out: of the tiles `within`, those where
 * most of the nine round it are in the mask. A wash is laid with a brush,
 * which neither leaves one tile out nor dabs one in. */
export function settled(
  mask: Uint8Array,
  within: Uint8Array,
  side: number,
): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = y * side + x;
      if (!within[i]) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= side) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < side) n += mask[yy * side + xx]!;
        }
      }
      if (n >= 5) out[i] = 1;
    }
  }
  return out;
}

/**
 * The edges of a mask's regions: each a closed loop, given as the middles
 * of the tile edges along it, x and y in turn, in tiles. Regions that touch
 * only at a corner may come out as one loop or two. Loops of fewer than
 * `least` edges are left out: a single tile has four.
 */
export function outlines(
  mask: Uint8Array,
  side: number,
  least = 0,
): number[][] {
  // Each edge that has the mask on one side only, from corner to corner,
  // with the mask on its right. A corner starts at most two.
  const across = side + 1;
  const first = new Int32Array(across * across).fill(-1);
  const second = new Int32Array(across * across).fill(-1);
  const edge = (from: number, to: number): void => {
    if (first[from]! < 0) first[from] = to;
    else second[from] = to;
  };
  const has = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < side && y < side && mask[y * side + x] === 1;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (!mask[y * side + x]) continue;
      const corner = y * across + x;
      if (!has(x, y - 1)) edge(corner, corner + 1);
      if (!has(x + 1, y)) edge(corner + 1, corner + 1 + across);
      if (!has(x, y + 1)) edge(corner + 1 + across, corner + across);
      if (!has(x - 1, y)) edge(corner + across, corner);
    }
  }
  const loops: number[][] = [];
  for (let start = 0; start < first.length; start++) {
    while (first[start]! >= 0) {
      const loop: number[] = [];
      let at = start;
      do {
        let to = second[at]!;
        if (to >= 0) second[at] = -1;
        else {
          to = first[at]!;
          first[at] = -1;
        }
        loop.push(
          ((at % across) + (to % across)) / 2,
          (Math.floor(at / across) + Math.floor(to / across)) / 2,
        );
        at = to;
      } while (at !== start);
      // A corner whose other edge was taken first still has it.
      if (first[start]! < 0 && second[start]! >= 0) {
        first[start] = second[start]!;
        second[start] = -1;
      }
      if (loop.length >= least * 2) loops.push(loop);
    }
  }
  return loops;
}

/** What a brushed line is drawn into: a path, or a test's list. */
export interface Stroke {
  moveTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void;
  closePath(): void;
}

/**
 * A loop (outlines) as one closed, rounded line: through every second of
 * its points where it is long, each moved by the hand's sway, up to
 * `wobble` of a tile. The stairs of a tile edge come out as a slope.
 */
export function brush(
  into: Stroke,
  loop: readonly number[],
  salt: number,
  wobble: number,
): void {
  const step = loop.length > 16 ? 4 : 2;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 1 < loop.length; i += step) {
    const x = loop[i]!;
    const y = loop[i + 1]!;
    // Twice the place is whole: the middles lie on half tiles.
    xs.push(x + sway(x * 2, y * 2, salt, wobble));
    ys.push(y + sway(x * 2, y * 2, salt + 1, wobble));
  }
  const n = xs.length;
  if (n < 3) return;
  into.moveTo((xs[n - 1]! + xs[0]!) / 2, (ys[n - 1]! + ys[0]!) / 2);
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    into.quadraticCurveTo(
      xs[i]!,
      ys[i]!,
      (xs[i]! + xs[next]!) / 2,
      (ys[i]! + ys[next]!) / 2,
    );
  }
  into.closePath();
}

/** A brushed tuft of trees: where, and how big across in tiles. */
export interface Tuft {
  x: number;
  y: number;
  r: number;
}

/**
 * The forest as a few tufts: the play square in cells `cell` tiles a side,
 * and one tuft for a cell with trees on ground that was seen. It stands on
 * one of the cell's own trees, the same one while that tree stands, and is
 * bigger for more of them. A tree alone in its cell is drawn one time in
 * three.
 */
export function tufts({map, fog}: Ground, cell = 3): Tuft[] {
  const {play, size} = map;
  const origin = playMin(map);
  const out: Tuft[] = [];
  for (let cy = 0; cy < play; cy += cell) {
    for (let cx = 0; cx < play; cx += cell) {
      let count = 0;
      let best = 2;
      let bx = 0;
      let by = 0;
      for (let y = cy; y < Math.min(play, cy + cell); y++) {
        for (let x = cx; x < Math.min(play, cx + cell); x++) {
          const i = tileIdx(x + origin, y + origin, size);
          if (map.node[i] !== Node.tree || (fog && !fog.explored[i])) continue;
          count++;
          const rank = hash2(x, y, 11);
          if (rank < best) {
            best = rank;
            bx = x;
            by = y;
          }
        }
      }
      if (count === 0 || (count === 1 && hash2(bx, by, 12) > 1 / 3)) continue;
      const full = Math.min(1, count / (cell * cell * 0.6));
      out.push({
        x: bx + 0.5 + sway(bx, by, 13, 0.2),
        y: by + 0.5 + sway(bx, by, 14, 0.2),
        r: (0.55 + 0.4 * full) * (cell / 3) * (0.9 + hash2(bx, by, 15) * 0.2),
      });
    }
  }
  return out;
}

/**
 * Short strokes of hatching on the hills and the mountains, all leaning
 * one way: each as two ends, x and y, in tiles. A hill has one on every
 * `every`th tile along its rows, each row shifted from the last, and a
 * mountain twice as many.
 */
export function hatching(
  wash: Uint8Array,
  side: number,
  every = 4,
): {hill: number[]; mountain: number[]} {
  const hill: number[] = [];
  const mountain: number[] = [];
  const half = Math.max(1, every >> 1);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const w = wash[y * side + x]!;
      if (w !== HILL && w !== MOUNTAIN) continue;
      const steep = w === MOUNTAIN;
      if (steep ? (x + y) % half !== 0 : (x + y * half) % every !== 0) {
        continue;
      }
      const cx = x + 0.5 + sway(x, y, 21, 0.18);
      const cy = y + 0.5 + sway(x, y, 22, 0.18);
      const long = (steep ? 0.62 : 0.5) * (0.85 + hash2(x, y, 23) * 0.3);
      const lean = 0.7 + sway(x, y, 24, 0.12);
      (steep ? mountain : hill).push(
        cx - long,
        cy + long * lean,
        cx + long,
        cy - long * lean,
      );
    }
  }
  return {hill, mountain};
}

/**
 * The trails as lines along their tiles' middles, each as long as it runs
 * straight: two ends, x and y, in tiles. Along the rows and the columns,
 * and corner to corner only where no tile beside joins the two. A trail
 * tile with none beside it is a line too short to be more than a dot.
 */
export function trailRuns({map, fog}: Ground): number[] {
  const {play, size} = map;
  const origin = playMin(map);
  const on = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= play || y >= play) return false;
    const i = tileIdx(x + origin, y + origin, size);
    return map.pathLevel[i]! > 0 && !(fog && !fog.explored[i]);
  };
  /** Joined to the tile a step away, where the step is its own way there. */
  const joined = (x: number, y: number, dx: number, dy: number): boolean =>
    on(x, y) &&
    on(x + dx, y + dy) &&
    (dx === 0 || dy === 0 || (!on(x + dx, y) && !on(x, y + dy)));
  const out: number[] = [];
  const steps = [
    [1, 0],
    [0, 1],
    [1, 1],
    [-1, 1],
  ] as const;
  for (let y = 0; y < play; y++) {
    for (let x = 0; x < play; x++) {
      if (!on(x, y)) continue;
      let lone = true;
      for (const [dx, dy] of steps) {
        if (joined(x - dx, y - dy, dx, dy)) {
          lone = false;
          continue; // The run started further back.
        }
        let n = 0;
        while (joined(x + n * dx, y + n * dy, dx, dy)) n++;
        if (n === 0) continue;
        lone = false;
        out.push(x + 0.5, y + 0.5, x + 0.5 + n * dx, y + 0.5 + n * dy);
      }
      if (lone) out.push(x + 0.45, y + 0.5, x + 0.55, y + 0.5);
    }
  }
  return out;
}

/** A roof as it is dabbed: a square about the footprint's middle, no
 * smaller than `least` tiles, a little turned and none of its corners
 * quite where it should be. The same for the same building. Four corners,
 * x and y. */
export function dab(
  f: {x: number; y: number; side: number},
  seed: number,
  least: number,
): number[] {
  const half = Math.max(least, f.side * 0.94) / 2;
  const cx = f.x + f.side / 2;
  const cy = f.y + f.side / 2;
  const turn = sway(seed, 1, 31, 0.16);
  const cos = Math.cos(turn) * half;
  const sin = Math.sin(turn) * half;
  const out: number[] = [];
  for (let c = 0; c < 4; c++) {
    const sx = c === 0 || c === 3 ? -1 : 1;
    const sy = c < 2 ? -1 : 1;
    const give = half * 0.14;
    out.push(
      cx + sx * cos - sy * sin + sway(seed, c, 32, give),
      cy + sx * sin + sy * cos + sway(seed, c, 33, give),
    );
  }
  return out;
}

/** Whether a building is a field: hatched, where others have a roof. */
function isField(b: BuildingSnap): boolean {
  return buildingDef(b.type).crops !== undefined;
}

/**
 * A number that changes when the ground layer has to be drawn again: when
 * ground is seen for the first time, a tree falls or grows, a trail is worn
 * or a field is laid out.
 */
export function groundKey(scene: MinimapScene): number {
  const {map, fog, viewer} = scene;
  const {play, size} = map;
  const origin = playMin(map);
  let h = 0x811c9dc5 ^ viewer ^ (fog ? 1 << 8 : 0);
  for (let y = origin; y < origin + play; y++) {
    let i = tileIdx(origin, y, size);
    for (let x = 0; x < play; x++, i++) {
      const v =
        fog && !fog.explored[i]
          ? 0
          : 1 +
            map.terrain[i]! +
            (map.node[i]! << 4) +
            (map.pathLevel[i]! > 0 ? 256 : 0) +
            (map.sea[i]! << 9);
      h = Math.imul(h ^ v, 0x01000193);
    }
  }
  for (const b of scene.buildings) {
    if (!isField(b) || !buildingShows(b, map, fog, viewer)) continue;
    h = Math.imul(h ^ (b.id * 2 + b.state), 0x01000193);
  }
  return h >>> 0;
}

// ——— Drawing it ———

type Context = CanvasRenderingContext2D;

export interface InkSize {
  /** The canvas's side, in its own pixels. */
  side: number;
  /** How big a tile is on the screen, in CSS pixels. */
  tilePx: number;
}

function sheet(side: number): {canvas: HTMLCanvasElement; context: Context} {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  return {canvas, context: canvas.getContext('2d')!};
}

function rgba(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const PAPER_RGB = rgba(PAPER);
const HEAT_RGB = INK_HEAT.map(rgba);

/** How much of the paper's colour lies over ground out of sight. */
const REMEMBERED = 0.5;
/** And over all the ground under an overlay, so that its marks lead. */
const UNDER = 0.62;

export class InkMinimap {
  #base: ReturnType<typeof sheet> | undefined;
  /** A pixel to a tile: what is paled, or the traffic. Drawn enlarged and
   * smoothed, which is a wash's soft edge. */
  #tiles: ReturnType<typeof sheet> | undefined;
  #pixels: ImageData | undefined;
  /** The canvas and overlay the ground was drawn for, and its groundKey. */
  #shape = '';
  #ground = -1;
  #basedAt = -Infinity;
  /** What the tile sheet holds: the fog grid and revision it was paled
   * from, or nothing of the kind. */
  #veiled: {grid: Uint8Array; revision: number} | undefined;

  /** Paint the scene on a canvas `size.side` square. */
  paint(
    context: Context,
    scene: MinimapScene,
    size: InkSize,
    now: number,
  ): void {
    const {map, overlay, fog} = scene;
    const {side} = size;
    // Another canvas or overlay is another picture, wanted at once. The
    // ground changing under the same one can wait its turn.
    const shape = `${side} ${size.tilePx} ${overlay?.kind === 'resources'}`;
    const ground = groundKey(scene);
    if (
      !this.#base ||
      shape !== this.#shape ||
      (ground !== this.#ground && now - this.#basedAt >= BASE_MS)
    ) {
      if (this.#base?.canvas.width !== side) this.#base = sheet(side);
      this.#shape = shape;
      this.#ground = ground;
      this.#basedAt = now;
      paintGround(this.#base.context, scene, size);
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.drawImage(this.#base.canvas, 0, 0);
    if (overlay?.kind === 'traffic') {
      context.fillStyle = PAPER;
      context.globalAlpha = UNDER;
      context.fillRect(0, 0, side, side);
      context.globalAlpha = 1;
      this.#veiled = undefined;
      this.#wash(context, side, map.play, true, tiles =>
        heatTiles(tiles, scene, overlay.heat),
      );
    } else if (!overlay && fog) {
      const fresh =
        this.#veiled?.grid === fog.visible &&
        this.#veiled.revision === fog.revision;
      this.#wash(context, side, map.play, !fresh, tiles =>
        veilTiles(tiles, scene),
      );
      this.#veiled = {grid: fog.visible, revision: fog.revision};
    }
    paintLive(context, scene, size);
  }

  /** Lay the tile sheet over the picture, enlarged, filled anew first if
   * it is out of date. */
  #wash(
    context: Context,
    side: number,
    play: number,
    stale: boolean,
    fill: (pixels: Uint8ClampedArray) => void,
  ): void {
    if (!this.#tiles || this.#tiles.canvas.width !== play) {
      this.#tiles = sheet(play);
      this.#pixels = this.#tiles.context.createImageData(play, play);
      stale = true;
    }
    if (stale) {
      fill(this.#pixels!.data);
      this.#tiles.context.putImageData(this.#pixels!, 0, 0);
    }
    context.imageSmoothingEnabled = true;
    context.drawImage(this.#tiles.canvas, 0, 0, side, side);
  }
}

/** The paper's colour over each tile seen and now out of sight. */
export function veilTiles(out: Uint8ClampedArray, {map, fog}: Ground): void {
  const {play, size} = map;
  const origin = playMin(map);
  const alpha = Math.round(REMEMBERED * 255);
  for (let y = 0, o = 0; y < play; y++) {
    let i = tileIdx(origin, y + origin, size);
    for (let x = 0; x < play; x++, i++, o += 4) {
      out[o] = PAPER_RGB[0];
      out[o + 1] = PAPER_RGB[1];
      out[o + 2] = PAPER_RGB[2];
      out[o + 3] = fog && fog.explored[i] && !fog.visible[i] ? alpha : 0;
    }
  }
}

/** The traffic's ink on each tile seen, as paintMinimap picks its step. */
export function heatTiles(
  out: Uint8ClampedArray,
  {map, fog}: Ground,
  heat: Float32Array,
): void {
  const {play, size} = map;
  const origin = playMin(map);
  for (let y = 0, o = 0; y < play; y++) {
    let i = tileIdx(origin, y + origin, size);
    for (let x = 0; x < play; x++, i++, o += 4) {
      out[o + 3] = 0;
      if (fog && !fog.explored[i]) continue;
      const beside = Math.max(
        heat[i - 1]!,
        heat[i + 1]!,
        heat[i - size]!,
        heat[i + size]!,
      );
      const here = Math.max(heat[i]!, beside * HEAT_SPILL);
      let at = HEAT_FROM.length - 1;
      while (at >= 0 && here < HEAT_FROM[at]!) at--;
      if (at < 0) continue;
      const colour = HEAT_RGB[at]!;
      out[o] = colour[0];
      out[o + 1] = colour[1];
      out[o + 2] = colour[2];
      out[o + 3] = 255;
    }
  }
}

/** Marks no smaller than they can be read at: how much bigger than a tile
 * would make them. */
function markScale(tilePx: number): number {
  return Math.max(1, 1.6 / tilePx);
}

function segments(context: Context, ends: readonly number[]): void {
  context.beginPath();
  for (let i = 0; i < ends.length; i += 4) {
    context.moveTo(ends[i]!, ends[i + 1]!);
    context.lineTo(ends[i + 2]!, ends[i + 3]!);
  }
  context.stroke();
}

/** The layer that seldom changes. */
function paintGround(
  context: Context,
  scene: MinimapScene,
  {side, tilePx}: InkSize,
): void {
  const {map, fog, viewer} = scene;
  const {play, size} = map;
  const origin = playMin(map);
  const k = side / play;
  const m = markScale(tilePx);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.setLineDash([]);
  context.fillStyle = PAPER;
  context.fillRect(0, 0, side, side);
  // From here on a tile is one unit.
  context.setTransform(k, 0, 0, k, 0, 0);
  context.lineJoin = 'round';
  context.lineCap = 'round';

  const wash = washes(scene);
  const seen = maskOf(wash, w => w !== BARE);
  const land = maskOf(wash, w => w >= FLAT);
  const calm = (kind: (w: number) => boolean): Uint8Array =>
    settled(maskOf(wash, kind), land, play);
  const area = (
    mask: Uint8Array,
    salt: number,
    wobble: number,
    least: number,
  ): Path2D => {
    const path = new Path2D();
    for (const loop of outlines(mask, play, least)) {
      brush(path, loop, salt, wobble);
    }
    return path;
  };
  const fill = (path: Path2D, colour: string, alpha: number): void => {
    context.fillStyle = colour;
    context.globalAlpha = alpha;
    context.fill(path);
    context.globalAlpha = 1;
  };
  const line = (
    path: Path2D,
    colour: string,
    width: number,
    alpha = 1,
  ): void => {
    context.strokeStyle = colour;
    context.lineWidth = width * m;
    context.globalAlpha = alpha;
    context.stroke(path);
    context.globalAlpha = 1;
  };

  // The edge of the play square, a faint ruled line on the bare paper.
  context.strokeStyle = INK;
  context.globalAlpha = 0.4;
  context.lineWidth = 0.3 * m;
  context.setLineDash([1.2 * m, 1.6 * m]);
  context.strokeRect(0.4 * m, 0.4 * m, play - 0.8 * m, play - 0.8 * m);
  context.setLineDash([]);
  context.globalAlpha = 1;

  // Water under everything seen, and the land laid over it with its coast
  // inked: where the land ends and where what is known of it does.
  fill(area(seen, 1, 0.3, 0), '#86aec2', 0.55);
  const shore = area(land, 3, 0.25, 0);
  fill(shore, '#cdd29a', 1);
  fill(
    area(
      calm(w => w === WET),
      5,
      0.25,
      6,
    ),
    '#93a98a',
    0.6,
  );
  fill(
    area(
      calm(w => w === HILL || w === MOUNTAIN),
      7,
      0.25,
      6,
    ),
    '#c9a86a',
    0.7,
  );
  const woods = area(
    calm(w => w === FOREST),
    9,
    0.25,
    6,
  );
  fill(woods, '#5f7a4d', 0.62);
  line(woods, '#33472c', 0.24, 0.6);
  line(shore, INK, 0.5);
  const pond = area(
    maskOf(wash, w => w === FRESH),
    11,
    0.15,
    0,
  );
  fill(pond, '#8fb9cb', 1);
  line(pond, INK, 0.3);

  const {hill, mountain} = hatching(wash, play, Math.round(4 * m));
  context.strokeStyle = '#6b4a26';
  context.lineWidth = 0.22 * m;
  context.globalAlpha = 0.8;
  segments(context, hill);
  context.strokeStyle = INK;
  context.lineWidth = 0.26 * m;
  segments(context, mountain);
  context.globalAlpha = 1;

  // Fields: fine hatching, square to the map as the furrows are.
  for (const b of scene.buildings) {
    if (!isField(b) || !buildingShows(b, map, fog, viewer)) continue;
    const f = footprintOf(b);
    const x = f.x - origin + 0.08;
    const y = f.y - origin + 0.08;
    const across = f.side - 0.16;
    context.fillStyle = '#e3cf8f';
    context.globalAlpha = b.state === State.built ? 0.9 : 0.5;
    context.fillRect(x, y, across, across);
    context.strokeStyle = '#8f6a1c';
    context.lineWidth = 0.15 * m;
    context.beginPath();
    const rows = Math.max(2, Math.round(across / 0.5 / m));
    const upright = hash2(b.id, 0, 41) < 0.5;
    for (let r = 0; r < rows; r++) {
      const at = ((r + 0.5) / rows) * across;
      if (upright) {
        context.moveTo(x + at, y + 0.1);
        context.lineTo(x + at, y + across - 0.1);
      } else {
        context.moveTo(x + 0.1, y + at);
        context.lineTo(x + across - 0.1, y + at);
      }
    }
    context.stroke();
    context.globalAlpha = 1;
  }

  // Trails, dotted.
  context.strokeStyle = '#4a3018';
  context.lineWidth = 0.42 * m;
  context.setLineDash([0.55 * m, 0.75 * m]);
  segments(context, trailRuns(scene));
  context.setLineDash([]);

  if (scene.overlay?.kind === 'resources') {
    paintResources(context, scene, m);
    return;
  }

  context.fillStyle = '#3b5a33';
  context.globalAlpha = 0.9;
  context.beginPath();
  for (const t of tufts(scene, Math.round(3 * m))) {
    // Three touches of the brush: a crown and two smaller beside it.
    for (let touch = 0; touch < 3; touch++) {
      const away = touch === 0 ? 0 : t.r * 0.75;
      const toward = hash2(t.x * 8, t.y * 8, 16) * Math.PI + touch * 2.3;
      const x = t.x + Math.cos(toward) * away;
      const y = t.y + Math.sin(toward) * away;
      const r = touch === 0 ? t.r * 0.85 : t.r * 0.6;
      context.moveTo(x + r, y);
      context.arc(x, y, r, 0, Math.PI * 2);
    }
  }
  context.fill();
  context.globalAlpha = 1;

  // Rock, iron sand, sulfur and fish: a small mark each, on its own tile.
  const dots = (node: number, r: number, colour: string): void => {
    context.fillStyle = colour;
    context.beginPath();
    for (let y = 0; y < play; y++) {
      let i = tileIdx(origin, y + origin, size);
      for (let x = 0; x < play; x++, i++) {
        if (map.node[i] !== node || !wash[y * play + x]) continue;
        context.moveTo(x + 0.5 + r * m, y + 0.5);
        context.arc(x + 0.5, y + 0.5, r * m, 0, Math.PI * 2);
      }
    }
    context.fill();
  };
  dots(Node.rock, 0.5, INK);
  dots(Node.rock, 0.27, '#e9e4d4');
  dots(Node.ironSand, 0.48, INK);
  dots(Node.ironSand, 0.3, '#b0532c');
  dots(Node.sulfurVent, 0.5, INK);
  dots(Node.sulfurVent, 0.3, '#e2bd2c');
  dots(Node.fish, 0.42, '#24566b');
  dots(Node.fish, 0.2, '#cfe2e6');
}

/** The resources overlay: the ground stepped back under a veil of paper,
 * and a bold mark on every tile with something to take. */
function paintResources(
  context: Context,
  scene: MinimapScene,
  m: number,
): void {
  const {map, fog} = scene;
  const {play, size} = map;
  const origin = playMin(map);
  context.fillStyle = PAPER;
  context.globalAlpha = UNDER;
  context.fillRect(0, 0, play, play);
  context.globalAlpha = 1;
  for (const [node, colour] of Object.entries(INK_RESOURCES)) {
    const r = (Number(node) === Node.tree ? 0.46 : 0.62) * m;
    context.fillStyle = colour;
    context.beginPath();
    for (let y = 0; y < play; y++) {
      let i = tileIdx(origin, y + origin, size);
      for (let x = 0; x < play; x++, i++) {
        if (map.node[i] !== Number(node) || (fog && !fog.explored[i])) continue;
        context.moveTo(x + 0.5 + r, y + 0.5);
        context.arc(x + 0.5, y + 0.5, r, 0, Math.PI * 2);
      }
    }
    context.fill();
  }
}

/** Roofs and people: every time. */
function paintLive(
  context: Context,
  scene: MinimapScene,
  {side, tilePx}: InkSize,
): void {
  const {map, fog, viewer, overlay, units} = scene;
  const origin = playMin(map);
  const k = side / map.play;
  const m = markScale(tilePx);
  context.setTransform(k, 0, 0, k, -origin * k, -origin * k);
  context.lineJoin = 'round';
  context.setLineDash([]);

  const seats = SEAT_INKS.length;
  const roofs: (Path2D | undefined)[] = Array.from({length: seats});
  const sites: (Path2D | undefined)[] = Array.from({length: seats});
  for (const b of scene.buildings) {
    if (isField(b) || !buildingShows(b, map, fog, viewer)) continue;
    const into = b.state === State.built ? roofs : sites;
    const path = (into[b.owner % seats] ??= new Path2D());
    const c = dab(footprintOf(b), b.id, 1.5 * m);
    path.moveTo(c[0]!, c[1]!);
    path.lineTo(c[2]!, c[3]!);
    path.lineTo(c[4]!, c[5]!);
    path.lineTo(c[6]!, c[7]!);
    path.closePath();
  }
  // Under an overlay roofs step back, so that its marks lead.
  context.globalAlpha = overlay ? 0.4 : 1;
  for (let seat = 0; seat < seats; seat++) {
    const built = roofs[seat];
    if (built) {
      context.strokeStyle = HALO;
      context.lineWidth = 0.5 * m;
      context.stroke(built);
      context.fillStyle = SEAT_INKS[seat]!;
      context.fill(built);
    }
    // A building site: its outline, and the paper inside it still bare.
    const site = sites[seat];
    if (site) {
      context.fillStyle = HALO;
      context.fill(site);
      context.strokeStyle = SEAT_INKS[seat]!;
      context.lineWidth = 0.32 * m;
      context.stroke(site);
    }
  }
  context.globalAlpha = 1;

  // People would hide what an overlay is there to show.
  if (overlay) return;
  const halo = new Path2D();
  const dots: (Path2D | undefined)[] = Array.from({length: seats});
  for (let i = 0; i < units.count; i++) {
    if (auxByte(units, i, 'hpPct') === 0) continue;
    const owner = auxByte(units, i, 'owner');
    const x = units.xs[i]!;
    const y = units.ys[i]!;
    if (!personShows(owner, x, y, map, fog, viewer)) continue;
    const kind = auxByte(units, i, 'kind');
    // Soldiers a little bigger than those who carry and work.
    const r = (kind >= UnitType.ashigaru ? 0.5 : 0.36) * m;
    halo.moveTo(x + r + 0.16 * m, y);
    halo.arc(x, y, r + 0.16 * m, 0, Math.PI * 2);
    const path = (dots[owner % seats] ??= new Path2D());
    path.moveTo(x + r, y);
    path.arc(x, y, r, 0, Math.PI * 2);
  }
  context.fillStyle = HALO;
  context.fill(halo);
  for (let seat = 0; seat < seats; seat++) {
    const path = dots[seat];
    if (!path) continue;
    context.fillStyle = SEAT_INKS[seat]!;
    context.fill(path);
  }
}
