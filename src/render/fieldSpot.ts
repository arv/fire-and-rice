/**
 * Where a farmer is drawn while working a paddy. The sim stands the farmer on
 * the paddy's door tile, outside the field. The view walks them out into it,
 * and they work their way slowly up and down the south-west plot between the
 * rows of hills, which bend with its banks, feet in the mud under the water, as the art lays it out
 * (tools/art/designs/buildings/ricePaddy.ts). The sim never hears of it.
 */
import {
  PADDY_BED,
  PADDY_PLOTS,
} from '../../tools/art/designs/buildings/ricePaddy.ts';
import {fromOutline, onRows} from '../../tools/art/lib/outline.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {doorTile, type Facing} from '../sim/footprint.ts';

/** A paddy as the view needs it to put its farmer in the field. */
export interface Field {
  /** The footprint's corner, its side, the way its door faces, and the
   * height its model stands at (tiles). */
  x: number;
  y: number;
  side: number;
  facing: Facing;
  floor: number;
  /** Its model's turn about the vertical, as the buildings are drawn. */
  turn: number;
}

export interface FieldSpot {
  x: number;
  y: number;
  /** The height of the mud the farmer stands in over the ground under the
   * spot, in tiles: the field is laid on the ground. */
  rise: number;
  /** The way along the row, as the view turns people: 0 is south. */
  heading: number;
}

/** Between every second row of hills, in metres, so as to stand between
 * them; and the pace along a lane, in metres a second. */
const LANE = 0.52;
const PACE = 0.12;
/** Kept this far in from the plot's banks, in metres. */
const INSET = 0.5;

/** The lanes between the rows of the south-west plot: how far across the rows
 * each is, and where along them it starts and ends. */
const LANES = lanes();

function lanes(): {across: number; from: number; to: number}[] {
  const {outline, rows} = PADDY_PLOTS[2]!;
  const out = [];
  const step = 0.1;
  // Half a row's spacing off the rows themselves.
  for (let across = -2.21; across < 2.3; across += LANE) {
    const inside = (s: number): boolean =>
      fromOutline(...onRows(rows, across, s), outline) < -INSET;
    if (!inside(0)) continue;
    let from = 0;
    let to = 0;
    while (inside(from - step)) from -= step;
    while (inside(to + step)) to += step;
    out.push({across, from, to});
  }
  return out;
}

const WALK = LANES.reduce((sum, l) => sum + l.to - l.from, 0);

/** Near enough the door's middle, in tiles, to be at it. */
const AT_DOOR = 0.8;

/** The paddy whose door the farmer stands at, if any. */
export function fieldAt(
  fields: readonly Field[],
  x: number,
  y: number,
): Field | null {
  for (const f of fields) {
    const door = doorTile(f, f.facing);
    if (
      Math.abs(door.x + 0.5 - x) < AT_DOOR &&
      Math.abs(door.y + 0.5 - y) < AT_DOOR
    ) {
      return f;
    }
  }
  return null;
}

/**
 * Where in the field, at `seconds`: up one lane between the rows and down
 * the next, round and round. Each farmer starts somewhere of their own.
 */
export function fieldSpot(
  field: Field,
  id: number,
  seconds: number,
): FieldSpot {
  const {rows} = PADDY_PLOTS[2]!;
  const s = (seconds * PACE + id * 7.3) % (WALK * 2);
  // There and back across all the lanes.
  let along = s < WALK ? s : WALK * 2 - s;
  let n = 0;
  while (n < LANES.length - 1 && along > LANES[n]!.to - LANES[n]!.from) {
    along -= LANES[n]!.to - LANES[n]!.from;
    n++;
  }
  const lane = LANES[n]!;
  const up = n % 2 === 0;
  const at = up ? lane.from + along : lane.to - along;
  const [mx, mz] = onRows(rows, lane.across, at);
  // The way the lane runs here, and which way along it they go.
  const way = up === s < WALK ? 0.05 : -0.05;
  const [nx, nz] = onRows(rows, lane.across, at + way);
  // The model is turned about its middle, then scaled to tiles.
  const c = Math.cos(field.turn);
  const sn = Math.sin(field.turn);
  const half = field.side / 2;
  const wx = (mx * c + mz * sn) / METRES_PER_TILE;
  const wz = (-mx * sn + mz * c) / METRES_PER_TILE;
  const dx = nx - mx;
  const dz = nz - mz;
  return {
    x: field.x + half + wx,
    y: field.y + half + wz,
    rise: PADDY_BED / METRES_PER_TILE,
    heading: Math.atan2(dx * c + dz * sn, -dx * sn + dz * c),
  };
}
