/**
 * How goods are stacked beside a building: one object for each good, so a
 * pile can be counted, with each kind in columns of its own.
 */
import {goodEntries, type GoodAmounts} from '../sim/defs/goods.ts';
import type {Facing} from '../sim/footprint.ts';
import type {GoodId} from '../sim/ids/types.ts';
import {CELL_DEPTH, CELL_WIDTH} from './goodShapes.ts';

export interface PileShape {
  /** Columns side by side, along the building's wall. */
  across: number;
  /** Objects in one column. */
  high: number;
  /** The most objects drawn. */
  most: number;
}

/** Finished goods waiting at the door. */
export const OUTPUT_PILE: PileShape = {across: 3, high: 4, most: 36};
/** What a building has in hand, against its front wall. */
export const INPUT_PILE: PileShape = {across: 2, high: 3, most: 12};

export interface PileItem {
  good: GoodId;
  /** Along the wall from the pile's middle, in tiles. */
  along: number;
  /** How many objects are under this one. */
  level: number;
  /** Away from the wall from the pile's first row, in tiles. */
  out: number;
}

export function layPile(goods: GoodAmounts, shape: PileShape): PileItem[] {
  const items: PileItem[] = [];
  let column = 0;
  for (const [good, count] of goodEntries(goods)) {
    let level = 0;
    for (let n = 0; n < count && items.length < shape.most; n++) {
      items.push({
        good,
        along: ((column % shape.across) - (shape.across - 1) / 2) * CELL_WIDTH,
        level,
        out: Math.floor(column / shape.across) * CELL_DEPTH,
      });
      if (++level === shape.high) {
        level = 0;
        column++;
      }
    }
    // The next kind starts its own column.
    if (level > 0) column++;
  }
  return items;
}

/** A door's directions: `out` away from the building, `along` its wall. */
export function doorAxes(facing: Facing): {
  out: [number, number];
  along: [number, number];
} {
  switch (facing) {
    case 0:
      return {out: [0, 1], along: [1, 0]};
    case 1:
      return {out: [-1, 0], along: [0, 1]};
    case 2:
      return {out: [0, -1], along: [-1, 0]};
    case 3:
      return {out: [1, 0], along: [0, -1]};
  }
}
