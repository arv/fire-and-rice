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
  width: 0.96,
  high: 4,
  most: 36,
};
/** What a building has in hand, against its front wall. */
export const INPUT_PILE: PileShape = {width: 0.64, high: 3, most: 24};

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

/** Floating point leaves a full row a hair over its width. */
const SLACK = 1e-6;

/**
 * Lays a pile out. Without `kept` each row is centred on the pile's spot,
 * which suits a heap laid once. With it the pile is one that things join
 * and leave one at a time, and nothing moves for that: `kept` is the kinds
 * of its columns in the order they were begun, which this brings up to
 * date. A column keeps its place, empty or not, while any begun after it
 * is still there; a new one is begun after the last, at the end where
 * whoever takes from the pile stands; and the rows run from the far end of
 * the pile's room, each as deep as its columns may grow.
 */
export function layPile(
  goods: GoodAmounts,
  shape: PileShape,
  specs: PileSpecs,
  kept?: GoodId[],
): PileItem[] {
  const holds = (spec: PileSpec): number =>
    spec.abreast * Math.min(spec.layers, shape.high);
  const order: Column[] = [];
  let drawn = 0;
  const left = new Map<GoodId, number>();
  for (const [good, count] of goodEntries(goods)) left.set(good, count);
  const fill = (good: GoodId): Column => {
    const spec = specs(good);
    const count = Math.min(
      left.get(good) ?? 0,
      holds(spec),
      shape.most - drawn,
    );
    left.set(good, (left.get(good) ?? 0) - count);
    drawn += count;
    return {spec, good, count};
  };
  for (const good of kept ?? []) order.push(fill(good));
  for (const [good] of goodEntries(goods)) {
    // Each kind starts its own column.
    while ((left.get(good) ?? 0) > 0 && drawn < shape.most) {
      order.push(fill(good));
      kept?.push(good);
    }
  }
  if (kept) {
    while (order.length > 0 && order.at(-1)!.count === 0) order.pop();
    kept.length = order.length;
  }

  const rows: Column[][] = [];
  let row: Column[] = [];
  let used = 0;
  for (const column of order) {
    const {width} = column.spec;
    if (row.length > 0 && used + width > shape.width + SLACK) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(column);
    used += width;
  }
  if (row.length > 0) rows.push(row);

  const items: PileItem[] = [];
  // The wall side of the row being laid: the first row's deepest thing is
  // centred on the pile's own spot.
  let edge = kept
    ? -(order[0] ? order[0].spec.depth : 0) / 2
    : -deepest(rows[0] ?? [], () => 1) / 2;
  for (const columns of rows) {
    let along = kept
      ? -shape.width / 2
      : -columns.reduce((n, c) => n + c.spec.width, 0) / 2;
    for (const {spec, good, count} of columns) {
      const layers = Math.min(spec.layers, shape.high);
      for (let n = 0; n < count; n++) {
        const [across, level] = cellOf(n, spec.abreast, layers);
        items.push({
          good,
          // From the far end of the row back: the pile grows to the end at
          // which whoever takes from it may stand (pileSlot.ts), and the
          // last laid is the one in reach there.
          along: -(along + spec.width / 2),
          level,
          out: edge + spec.depth * (across + 0.5),
        });
      }
      along += spec.width;
    }
    edge += deepest(columns, c =>
      kept
        ? c.spec.abreast
        : acrossOf(
            c.count,
            c.spec.abreast,
            Math.min(c.spec.layers, shape.high),
          ),
    );
  }
  return items;
}

/** How many side by side are built up together in a column. */
const BUILT_UP = 2;

/**
 * Where the nth thing laid in a column lies: how many are between it and the
 * wall, and how many under it. A column is built up two abreast at a time,
 * to its full height before the next two are begun, so that the last laid,
 * which is the first taken, has one of its fellows at most between it and
 * whoever stands before the pile to take it.
 */
function cellOf(n: number, abreast: number, layers: number): [number, number] {
  const block = BUILT_UP * layers;
  const first = Math.floor(n / block) * BUILT_UP;
  const wide = Math.max(1, Math.min(BUILT_UP, abreast - first));
  const within = n % block;
  return [first + (within % wide), Math.floor(within / wide)];
}

/** How many side by side a column of `count` is. */
function acrossOf(count: number, abreast: number, layers: number): number {
  let across = 0;
  for (let n = Math.max(0, count - BUILT_UP); n < count; n++) {
    across = Math.max(across, cellOf(n, abreast, layers)[0] + 1);
  }
  return across;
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
