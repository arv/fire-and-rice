/**
 * What the editor draws over the map, as a debug overlay (the view's one way
 * to tint tiles and draw lines): the brush under the pointer, once for each
 * fold, and the lines the folds divide the map along.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import type {DebugOverlay} from '../sim/debug/overlay.ts';
import {foldBasis, rotatePoint} from './symmetry.ts';

export function editorOverlay(
  size: number,
  folds: number,
  radius: number,
  pointer: {x: number; y: number} | null,
): DebugOverlay {
  const heat = new Map<number, number>();
  const arrows: DebugOverlay['arrows'] = [];
  const mid = size / 2;
  for (const step of foldBasis(folds)) {
    if (folds > 1) {
      const end = rotatePoint(mid, 0, size, step);
      arrows.push({x0: mid, y0: mid, x1: end.x, y1: end.y});
    }
    if (!pointer) continue;
    const c = rotatePoint(pointer.x, pointer.y, size, step);
    for (let y = Math.floor(c.y - radius); y <= c.y + radius; y++) {
      for (let x = Math.floor(c.x - radius); x <= c.x + radius; x++) {
        if (!inBounds(x, y, size)) continue;
        const dx = x + 0.5 - c.x;
        const dy = y + 0.5 - c.y;
        if (dx * dx + dy * dy <= radius * radius) {
          heat.set(tileIdx(x, y, size), 0.5);
        }
      }
    }
  }
  return {
    lines: [],
    heat: [...heat].map(([tile, value]) => ({tile, value})),
    arrows,
  };
}
