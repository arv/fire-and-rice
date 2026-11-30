import {inBounds, tileIdx} from '../shared/grid.ts';
import {clamp, hash2} from '../shared/math.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {NodeId, TerrainId} from '../sim/ids/types.ts';
import {recomputeTileBlocked} from '../sim/map.ts';
import type {EditorMapState} from './editorMap.ts';
import {foldBasis, rotatePoint} from './symmetry.ts';

/** What a click paints. The start-move tool lives in the controls, not here. */
export type Tool =
  | {kind: 'terrain'; terrain: TerrainId}
  | {kind: 'node'; node: NodeId} // Node.none = eraser
  | {kind: 'height'; dir: 1 | -1}
  | {kind: 'noise'};

export interface BrushOptions {
  /** Disc radius in tiles (Euclidean, measured to tile centers). */
  radius: number;
  /** Kaleidoscope fold count; 1 = plain painting. */
  folds: number;
  /** Height step per stamp at the brush center, before falloff. */
  strength?: number;
  /**
   * Where this stroke began. The fray/scatter jitter is anchored here for
   * the whole stroke, so dragging back and forth never re-rolls the gaps
   * a pass already left — a moving per-stamp field would fill them in.
   * Defaults to the stamp center (single clicks).
   */
  anchor?: {x: number; y: number};
}

/** What a painted node holds. */
export const NODE_AMOUNTS: Record<number, number> = {
  [Node.tree]: 1,
  [Node.sapling]: 1,
  [Node.rock]: 40,
  [Node.sulfurVent]: 40,
  [Node.ironSand]: 40,
  [Node.fish]: 20,
};

/** Which ground a node may stand on: fish in water, the rest on land. Task
 * 1A refines this. */
export function nodeFits(node: NodeId, terrain: number): boolean {
  return node === Node.fish
    ? terrain === Terrain.water
    : terrain !== Terrain.water;
}

/**
 * Height bands the brush keeps terrain honest against (worldgen's own, see
 * computeTerrain): water beds run -0.34..-1.5 and must stay below the
 * water plane or the shader discards into a hole; land runs 0.04..2.55 and
 * the vertex painter reads bare rock above ~0.9.
 */
const WATER_PAINT_DEPTH = -0.75;
const WATER_BED_MIN = -1.6;
const WATER_BED_MAX = -0.4;
const LAND_MIN = 0.05;
const LAND_MAX = 2.55;
const GRASS_FLOOR = 0.3;
const ROCK_FLOOR = 1.1;

/** Default height change per stamp for the raise/lower tool. */
export const HEIGHT_STEP = 0.18;

/**
 * The organic edge: each tile draws its own radius threshold, so a stamp
 * comes out lobed and frayed the way worldgen's ponds and clusters do —
 * a ruler-perfect circle reads as a sticker on the landscape. Resources
 * additionally thin out inside the disc at worldgen's own cluster
 * densities, so a painted grove scatters like a generated one.
 *
 * Both jitters are keyed in the STAMP'S OWN FRAME — the tile's offset
 * from the fold center, rotated back by that fold — never on raw tile
 * indices: kaleidoscope copies must fray identically, and a hash of grid
 * position would give every copy a different edge.
 */
const FRAY_MIN = 0.78;
const FRAY_SPAN = 0.4;
/** Groves and outcrops scatter; seams and vents paint solid. */
const PAINT_DENSITY: Record<number, number> = {
  [Node.tree]: 0.75,
  [Node.sapling]: 0.75,
  [Node.rock]: 0.85,
  [Node.fish]: 0.1,
};

/** Jitter in [0,1) from stamp-local coords, quantized to half tiles. */
function localHash(qx: number, qy: number, salt: number): number {
  return hash2(Math.round(qx * 2) + salt * 131, Math.round(qy * 2) - salt * 57);
}

/** Smooth value noise over stamp-local coords — bilinear over a hashed
 * lattice, the same construction worldgen's heightfield uses. */
function localNoise(
  qx: number,
  qy: number,
  scale: number,
  salt: number,
): number {
  const fx = qx / scale;
  const fy = qy / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const h = (cx: number, cy: number): number =>
    hash2(cx * 373 + salt * 17, cy * 179 - salt * 41);
  const a = h(x0, y0);
  const b = h(x0 + 1, y0);
  const c = h(x0, y0 + 1);
  const d = h(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/**
 * The roughen tool's relief at one stamp-local point: two octaves of
 * smooth noise, signed. Anchored to the stroke like the fray field, so
 * going over an area again deepens the SAME hills rather than churning
 * new ones — pressure, not shimmer.
 */
const NOISE_STEP = 0.14;
function reliefAt(qx: number, qy: number): number {
  return (
    localNoise(qx, qy, 6, 1) * 0.65 + localNoise(qx, qy, 2.5, 2) * 0.35 - 0.5
  );
}

/**
 * One brush stamp at continuous grid point (cx, cy), replicated across the
 * kaleidoscope folds. Mutates state.map and returns the deduped indices of
 * every tile it changed. A tile covered by two overlapping fold discs (near
 * the map center) is applied exactly once per stamp — height strokes would
 * otherwise double up where the copies meet.
 */
export function applyBrush(
  state: EditorMapState,
  tool: Tool,
  cx: number,
  cy: number,
  o: BrushOptions,
): number[] {
  const {map} = state;
  const size = map.size;
  const r = Math.max(0.5, o.radius);

  // The eraser stays a clean, predictable disc; sculpting has its own
  // smooth falloff. Everything painted frays.
  const frayed =
    tool.kind === 'terrain' ||
    (tool.kind === 'node' && tool.node !== Node.none);
  const density = tool.kind === 'node' ? (PAINT_DENSITY[tool.node] ?? 1) : 1;
  const needsLocal = frayed || density < 1 || tool.kind === 'noise';
  const reach = frayed ? r * (FRAY_MIN + FRAY_SPAN) : r;

  // Where the fold discs overlap (near the map center) a tile belongs to
  // several copies at once. Its falloff distance is the distance to the
  // NEAREST copy — "first disc wins" would break the symmetry, because
  // which disc scans first is not a rotation-invariant question. A tile
  // is in the stamp if ANY copy's (frayed) edge reaches it; the union of
  // congruent lobes is itself symmetric.
  const anchor = o.anchor ?? {x: cx, y: cy};
  // tile index -> nearest fold's dist² plus that fold's stroke-local
  // coords (the roughen tool reads its relief field there).
  const touched = new Map<number, {d2: number; qx: number; qy: number}>();
  for (const step of foldBasis(o.folds)) {
    const c = rotatePoint(cx, cy, size, step);
    const a = rotatePoint(anchor.x, anchor.y, size, step);
    const x0 = Math.max(0, Math.floor(c.x - reach - 1));
    const x1 = Math.min(size - 1, Math.ceil(c.x + reach + 1));
    const y0 = Math.max(0, Math.floor(c.y - reach - 1));
    const y1 = Math.min(size - 1, Math.ceil(c.y + reach + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - c.x;
        const dy = y + 0.5 - c.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > reach * reach) continue;
        let qx = 0;
        let qy = 0;
        if (needsLocal) {
          // The tile's offset in the stroke's own frame (anchored at the
          // stroke start, rotated back by this fold), so every copy sees
          // the same jitter field and it holds still under a drag.
          const ax = x + 0.5 - a.x;
          const ay = y + 0.5 - a.y;
          qx = ax * step.cos + ay * step.sin;
          qy = -ax * step.sin + ay * step.cos;
          if (frayed) {
            const rEff = r * (FRAY_MIN + FRAY_SPAN * localHash(qx, qy, 3));
            if (d2 > rEff * rEff) continue;
          }
          if (density < 1 && localHash(qx, qy, 7) > density) continue;
        } else if (d2 > r * r) {
          continue;
        }
        const i = tileIdx(x, y, size);
        const prev = touched.get(i);
        if (prev === undefined || d2 < prev.d2) touched.set(i, {d2, qx, qy});
      }
    }
  }

  const dirty: number[] = [];
  for (const [i, t] of touched) {
    if (applyToTile(state, tool, i, Math.sqrt(t.d2) / r, o, t.qx, t.qy))
      dirty.push(i);
  }

  // Walkability follows at once; the scenery margin stays unwalkable.
  for (const i of dirty) recomputeTileBlocked(map, i);
  return dirty;
}

/** Smoothstep falloff from the stamp center (1) to the disc edge (0). */
function falloff(t: number): number {
  const inv = clamp(1 - t, 0, 1);
  return inv * inv * (3 - 2 * inv);
}

/** Apply one tool to one tile; returns whether anything changed.
 * `qx`/`qy` are the tile's stroke-local coords (the roughen field). */
function applyToTile(
  state: EditorMapState,
  tool: Tool,
  i: number,
  distNorm: number,
  o: BrushOptions,
  qx: number,
  qy: number,
): boolean {
  const {map} = state;
  switch (tool.kind) {
    case 'terrain': {
      const before = map.terrain[i]!;
      const beforeH = map.height[i]!;
      map.terrain[i] = tool.terrain;
      const node = map.node[i]! as NodeId;
      if (node !== Node.none && !nodeFits(node, tool.terrain)) {
        map.node[i] = Node.none;
        map.nodeAmt[i] = 0;
      }
      if (tool.terrain === Terrain.water) {
        // A water bed sits below the water plane.
        map.height[i] = Math.min(beforeH, WATER_PAINT_DEPTH);
      } else if (tool.terrain === Terrain.mountain) {
        map.height[i] = Math.max(beforeH, ROCK_FLOOR);
      } else if (beforeH < LAND_MIN) {
        map.height[i] = GRASS_FLOOR; // lift a former bed out of the water
      }
      return before !== tool.terrain || map.height[i] !== beforeH;
    }
    case 'node': {
      if (map.node[i] === tool.node) return false;
      if (tool.node !== Node.none && !nodeFits(tool.node, map.terrain[i]!)) {
        return false;
      }
      map.node[i] = tool.node;
      map.nodeAmt[i] = NODE_AMOUNTS[tool.node] ?? 0;
      return true;
    }
    case 'height':
    case 'noise': {
      const step =
        tool.kind === 'noise'
          ? NOISE_STEP * 2 * reliefAt(qx, qy) * falloff(distNorm)
          : (o.strength ?? HEIGHT_STEP) * tool.dir * falloff(distNorm);
      if (step === 0) return false;
      const before = map.height[i]!;
      // The terrain tag stays authoritative: sculpting deepens or shoals a
      // bed but never lifts it into land, and never digs a meadow under
      // the waterline — that's the water brush's job.
      const after =
        map.terrain[i] === Terrain.water
          ? clamp(before + step, WATER_BED_MIN, WATER_BED_MAX)
          : clamp(before + step, LAND_MIN, LAND_MAX);
      if (after === before) return false;
      map.height[i] = after;
      return true;
    }
  }
}

/**
 * A stroke segment (one pointermove step): stamps every half-radius along
 * the line so a fast drag leaves no gaps. Returns deduped dirty indices.
 */
export function applyStroke(
  state: EditorMapState,
  tool: Tool,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  o: BrushOptions,
): number[] {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  const stepLen = Math.max(0.5, o.radius / 2);
  const steps = Math.max(1, Math.ceil(dist / stepLen));
  const dirty = new Set<number>();
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    for (const i of applyBrush(state, tool, cx, cy, o)) dirty.add(i);
  }
  return [...dirty];
}

/** Is there anything for this tool to do at this map point? (cursor tint) */
export function toolApplies(
  state: EditorMapState,
  tool: Tool,
  x: number,
  y: number,
): boolean {
  if (!inBounds(x, y, state.map.size)) return false;
  const i = tileIdx(Math.floor(x), Math.floor(y), state.map.size);
  if (tool.kind === 'node' && tool.node !== Node.none) {
    return nodeFits(tool.node, state.map.terrain[i]!);
  }
  return true;
}
