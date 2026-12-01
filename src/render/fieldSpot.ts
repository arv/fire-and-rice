/**
 * Where a farmer is drawn while working a paddy. The sim stands the farmer on
 * the paddy's door tile, outside the field. The view walks them out into it,
 * and they work their way slowly up and down the south-west plot between the
 * rows of hills, feet in the mud under the water, as the art lays it out
 * (tools/art/designs/buildings/ricePaddy.ts). The sim never hears of it.
 */
import {
  PADDY_BED,
  PADDY_PLOTS,
} from '../../tools/art/designs/buildings/ricePaddy.ts';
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
const INSET = 0.45;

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
  const [west, east, north, south] = PADDY_PLOTS[1];
  const w0 = west + INSET;
  const lanes = Math.max(1, Math.floor((east - INSET - w0) / LANE) + 1);
  const length = south - north - INSET * 2;
  const total = lanes * length;
  const s = (seconds * PACE + id * 7.3) % (total * 2);
  // There and back across all the lanes.
  const along = s < total ? s : total * 2 - s;
  const lane = Math.min(lanes - 1, Math.floor(along / length));
  const into = along - lane * length;
  const down = (lane % 2 === 0) === s < total;
  const mx = w0 + lane * LANE;
  const mz = down ? north + INSET + into : south - INSET - into;
  // The model is turned about its middle, then scaled to tiles.
  const c = Math.cos(field.turn);
  const n = Math.sin(field.turn);
  const half = field.side / 2;
  const wx = (mx * c + mz * n) / METRES_PER_TILE;
  const wz = (-mx * n + mz * c) / METRES_PER_TILE;
  // Walking south in the model when going down the lane.
  const dz = down ? 1 : -1;
  return {
    x: field.x + half + wx,
    y: field.y + half + wz,
    rise: PADDY_BED / METRES_PER_TILE,
    heading: Math.atan2(dz * n, dz * c),
  };
}
