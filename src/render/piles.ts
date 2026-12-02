/**
 * How goods are stacked beside a building: one object for each good, so a
 * pile can be counted, with each kind in columns of its own. A column is a
 * few things side by side, in layers; columns stand along the wall in rows.
 */
import {goodEntries, type GoodAmounts} from '../sim/defs/goods.ts';
import {
  ANGLE_STEPS,
  facingOfAngle,
  isTurned,
  type Facing,
} from '../sim/footprint.ts';
import type {GoodId} from '../sim/ids/types.ts';
import {CELL_DEPTH, CELL_WIDTH} from './goodShapes.ts';

export interface PileShape {
  /** The longest row, along the building's wall, in tiles. */
  width: number;
  /** The most layers in a column. */
  high: number;
  /** The most objects drawn. */
  most: number;
}

/** Finished goods waiting at the door. */
export const OUTPUT_PILE: PileShape = {
  width: 3 * CELL_WIDTH,
  high: 4,
  most: 36,
};
/** What a building has in hand, against its front wall. */
export const INPUT_PILE: PileShape = {width: 2 * CELL_WIDTH, high: 3, most: 24};

/** The room one kind of good takes in a pile, in tiles. */
export interface PileSpec {
  /** One object's, along the wall and away from it. */
  width: number;
  depth: number;
  /** From one layer to the next. */
  step: number;
  /** Objects side by side in a layer, away from the wall. */
  abreast: number;
  /** The most layers. */
  layers: number;
}

/** The stand-in goods all take one cell, one to a layer. Their height is the
 * view's to say (goodsLayer.ts). */
export const STAND_IN_PILE: PileSpec = {
  width: CELL_WIDTH,
  depth: CELL_DEPTH,
  step: 0,
  abreast: 1,
  layers: 4,
};

export type PileSpecs = (good: GoodId) => PileSpec;

export interface PileItem {
  good: GoodId;
  /** Along the wall from the pile's middle, in tiles. */
  along: number;
  /** How many layers are under this one. */
  level: number;
  /** Away from the wall from the pile's first row, in tiles. */
  out: number;
}

interface Column {
  spec: PileSpec;
  good: GoodId;
  count: number;
}

/** Floating point leaves a row of three cells a hair over three cells wide. */
const SLACK = 1e-6;

export function layPile(
  goods: GoodAmounts,
  shape: PileShape,
  specs: PileSpecs = () => STAND_IN_PILE,
): PileItem[] {
  const rows: Column[][] = [];
  let row: Column[] = [];
  let used = 0;
  let drawn = 0;
  for (const [good, count] of goodEntries(goods)) {
    const spec = specs(good);
    const holds = spec.abreast * Math.min(spec.layers, shape.high);
    // Each kind starts its own column.
    for (let left = count; left > 0 && drawn < shape.most;) {
      const take = Math.min(left, holds, shape.most - drawn);
      if (row.length > 0 && used + spec.width > shape.width + SLACK) {
        rows.push(row);
        row = [];
        used = 0;
      }
      row.push({spec, good, count: take});
      used += spec.width;
      left -= take;
      drawn += take;
    }
  }
  if (row.length > 0) rows.push(row);

  const items: PileItem[] = [];
  // The wall side of the row being laid: the first row's deepest thing is
  // centred on the pile's own spot.
  let edge = -deepest(rows[0] ?? [], () => 1) / 2;
  for (const columns of rows) {
    let along = -columns.reduce((n, c) => n + c.spec.width, 0) / 2;
    for (const {spec, good, count} of columns) {
      for (let n = 0; n < count; n++) {
        items.push({
          good,
          along: along + spec.width / 2,
          level: Math.floor(n / spec.abreast),
          out: edge + spec.depth * ((n % spec.abreast) + 0.5),
        });
      }
      along += spec.width;
    }
    edge += deepest(columns, c => Math.min(c.count, c.spec.abreast));
  }
  return items;
}

/** How far a row reaches out, with so many side by side in each column. */
function deepest(
  columns: readonly Column[],
  abreast: (column: Column) => number,
): number {
  return columns.reduce((n, c) => Math.max(n, c.spec.depth * abreast(c)), 0);
}

/** The turn a model is given to look `angle` (sim/footprint.ts): radians
 * about the vertical, the short way round from south. */
export function angleTurn(angle: number): number {
  const half = ANGLE_STEPS / 2;
  return ((angle > half ? angle - ANGLE_STEPS : angle) / half) * Math.PI;
}

/** The directions of a door that looks `angle`, which at a quarter turn are
 * those of its side. */
export function angleAxes(angle: number): ReturnType<typeof doorAxes> {
  if (!isTurned(angle)) return doorAxes(facingOfAngle(angle));
  const turn = angleTurn(angle);
  const sin = Math.sin(turn);
  const cos = Math.cos(turn);
  return {out: [sin, cos], along: [cos, -sin]};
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
