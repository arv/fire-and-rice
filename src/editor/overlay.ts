/**
 * What the editor draws over the map, as a debug overlay (the view's one way
 * to tint tiles and draw lines): the edge of the playable square, the places a chosen building can stand, the tiles the brush would change
 * under the pointer, once for each fold, and the lines the folds divide the
 * map along.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import type {DebugOverlay} from '../sim/debug/overlay.ts';
import {nodeFits} from '../sim/defs/terrain.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {playMax, playMin, type GameMap} from '../sim/map.ts';
import {foldBasis, rotatePoint, tileImages} from './symmetry.ts';
import type {EditorTool} from './tools.ts';

/** The overlay's colours run from blue through yellow to red. */
const SITE = 0;
const BRUSH = 0.5;
const REFUSED = 1;

export interface OverlayInput {
  map: GameMap;
  tool: EditorTool;
  folds: number;
  radius: number;
  pointer: {x: number; y: number} | null;
  /** Tiles to mark as buildable for the site view. */
  sites: readonly number[];
}

/** Whether the tool can do anything to this tile. */
export function toolFits(
  map: GameMap,
  tool: EditorTool,
  tile: number,
): boolean {
  if (tool.kind === 'node') {
    return tool.node === Node.none || nodeFits(tool.node, map.terrain[tile]!);
  }
  // Water keeps its bed under the level brush.
  return tool.kind !== 'level' || map.terrain[tile] !== Terrain.water;
}

/** The playable square's four sides, as lines. Lines draw over everything,
 * where a tint at the coast would lie under the sea. */
export function borderLines(map: GameMap): DebugOverlay['arrows'] {
  const lo = playMin(map);
  const hi = playMax(map);
  return [
    {x0: lo, y0: lo, x1: hi, y1: lo},
    {x0: hi, y0: lo, x1: hi, y1: hi},
    {x0: hi, y0: hi, x1: lo, y1: hi},
    {x0: lo, y0: hi, x1: lo, y1: lo},
  ];
}

/** The tiles the brush covers at a point, once for each fold. */
function brushTiles(input: OverlayInput): Set<number> {
  const {map, folds, pointer, tool} = input;
  const {size} = map;
  const out = new Set<number>();
  if (!pointer) return out;
  // The start tool takes hold of a headquarters, 3 tiles across.
  const radius = tool.kind === 'start' ? 1.5 : input.radius;
  if (radius === 0) {
    const x = Math.floor(pointer.x);
    const y = Math.floor(pointer.y);
    for (const i of tileImages(x, y, size, folds)) out.add(i);
    return out;
  }
  for (const step of foldBasis(folds)) {
    const c = rotatePoint(pointer.x, pointer.y, size, step);
    for (let y = Math.floor(c.y - radius); y <= c.y + radius; y++) {
      for (let x = Math.floor(c.x - radius); x <= c.x + radius; x++) {
        if (!inBounds(x, y, size)) continue;
        const dx = x + 0.5 - c.x;
        const dy = y + 0.5 - c.y;
        if (dx * dx + dy * dy <= radius * radius) out.add(tileIdx(x, y, size));
      }
    }
  }
  return out;
}

export function editorOverlay(input: OverlayInput): DebugOverlay {
  const {map, folds, tool} = input;
  const heat = new Map<number, number>();
  for (const i of input.sites) heat.set(i, SITE);
  for (const i of brushTiles(input)) {
    heat.set(i, toolFits(map, tool, i) ? BRUSH : REFUSED);
  }
  const arrows = borderLines(map);
  const mid = map.size / 2;
  if (folds > 1) {
    for (const step of foldBasis(folds)) {
      const end = rotatePoint(mid, 0, map.size, step);
      arrows.push({x0: mid, y0: mid, x1: end.x, y1: end.y});
    }
  }
  return {
    lines: [],
    heat: [...heat].map(([tile, value]) => ({tile, value})),
    arrows,
  };
}
