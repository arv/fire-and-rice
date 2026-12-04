/**
 * Where a farmer is drawn while working a paddy, and at what. The sim stands
 * the farmer on the paddy's door tile, outside the field. The view walks them
 * out into the south-west plot, feet in the mud, as the art lays it out
 * (tools/art/designs/buildings/ricePaddy.ts), and what they do there follows
 * what the field shows: setting out seedlings and weeding along the lanes
 * between the rows of hills, reaping along the edge of the rice still
 * standing, hanging the sheaves on the rack, and putting up the straw in
 * winter. The sim never hears of it.
 */
import {
  PADDY_BED,
  PADDY_PLOTS,
  PADDY_RACK,
  PADDY_STACKS,
  type FieldStage,
} from '../../tools/art/designs/buildings/ricePaddy.ts';
import {fromOutline, onRows} from '../../tools/art/lib/outline.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {doorTile, type Facing} from '../sim/footprint.ts';
import {FARMER_WORKS} from './art/workClipsFields.ts';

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
  /** What the field shows, and the share of its rice that stands
   * (paddyLook.ts); a flooded field if left out. */
  look?: {field: FieldStage; standing: number};
}

export interface FieldSpot {
  x: number;
  y: number;
  /** The height of the mud the farmer stands in over the ground under the
   * spot, in tiles: the field is laid on the ground. */
  rise: number;
  /** The way they face, as the view turns people: 0 is south. */
  heading: number;
  /** Which of the farmer's motions is made there (`FARMER_WORKS`). */
  work: number;
}

/** A place in the field, in metres about the middle of the model, and the
 * way faced there. */
interface Place {
  x: number;
  z: number;
  to: readonly [number, number];
  work: (typeof FARMER_WORKS)[number];
}

/** Between every second row of hills, in metres, so as to stand between
 * them. */
const LANE = 0.52;
/** Kept this far in from the plot's banks, in metres. */
const INSET = 0.5;
/** A farmer works where they stand for this long, then moves this far on,
 * taking this share of the time to do it: metres and seconds. */
const STAY = 3.4;
const MOVE = 0.4;
const MOVING = 0.18;

/** The plot the farmer works: the south-west one. */
const PLOT = PADDY_PLOTS[2]!;

const inside = (x: number, z: number, inset: number): boolean =>
  fromOutline(x, z, PLOT.outline) < -inset;

/** The lanes between the rows of the plot: how far across the rows each is,
 * and where along them it starts and ends. */
const LANES = lanes();

function lanes(): {across: number; from: number; to: number}[] {
  const out = [];
  const step = 0.1;
  // Half a row's spacing off the rows themselves.
  for (let across = -2.21; across < 2.3; across += LANE) {
    const within = (s: number): boolean =>
      inside(...onRows(PLOT.rows, across, s), INSET);
    if (!within(0)) continue;
    let from = 0;
    let to = 0;
    while (within(from - step)) from -= step;
    while (within(to + step)) to += step;
    out.push({across, from, to});
  }
  return out;
}

const WALK = LANES.reduce((sum, l) => sum + l.to - l.from, 0);

/** How far gone along a way of `length` there and back, in metres: a stay,
 * then a short move on, over and over. Each farmer is somewhere of their
 * own. */
function gone(id: number, seconds: number, length: number): number {
  const n = seconds / STAY + id * 7.3;
  const part = n % 1;
  const eased = Math.min(1, part / MOVING);
  const moved = eased * eased * (3 - 2 * eased);
  return ((Math.floor(n) + moved) * MOVE) % (length * 2);
}

/** Up one lane between the rows and down the next, round and round. */
function inLanes(id: number, seconds: number, work: Place['work']): Place {
  const s = gone(id, seconds, WALK);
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
  const [x, z] = onRows(PLOT.rows, lane.across, at);
  // The way the lane runs here, and which way along it they go.
  const way = up === s < WALK ? 0.05 : -0.05;
  const [nx, nz] = onRows(PLOT.rows, lane.across, at + way);
  return {x, z, to: [nx - x, nz - z], work};
}

/** How far south each of the plot's hills stands, near enough: the rice is
 * reaped from the north, one swathe after another (tools/art/lib/field.ts),
 * so the share that stands says where its edge is. */
const HILLS_SOUTH = hillsSouth();

function hillsSouth(): number[] {
  const out = [];
  for (let z = 0.5; z < 4; z += 0.05) {
    for (let x = -4; x < 1.5; x += 0.05) {
      if (inside(x, z, 0.2)) out.push(z);
    }
  }
  return out;
}

/** How far south the edge of the standing rice lies when `standing` of it
 * is left. */
export function riceEdge(standing: number): number {
  const cut = Math.round(
    (1 - Math.min(1, Math.max(0, standing))) * (HILLS_SOUTH.length - 1),
  );
  return HILLS_SOUTH[cut]!;
}

/** How far north of the standing rice the reaper stands, in the stubble:
 * the sickle reaches the rest. */
export const REAP_REACH = 0.38;

/** The stretch a reaper walks: how far south it lies, and its ends. */
interface Swathe {
  z: number;
  west: number;
  east: number;
}

/** The stretches found so far, by how far south the search for each began.
 * The rice's edge is one of a few hundred places (`HILLS_SOUTH`), and finding
 * the stretch at one measures the plot's outline some hundreds of times:
 * every frame, for every farmer reaping, that was most of the frame. */
const SWATHES = new Map<number, Swathe>();

function swatheFrom(start: number): Swathe {
  let found = SWATHES.get(start);
  if (found) return found;
  let z = start;
  let west = 0;
  let east = 0;
  const span = (): boolean => {
    const xs = [];
    for (let x = -4; x < 1.5; x += 0.05) if (inside(x, z, 0.35)) xs.push(x);
    west = xs[0] ?? 0;
    east = xs[xs.length - 1] ?? 0;
    return east - west > 0.6;
  };
  // Before the first swathe is cut they stand in the plot's north end.
  while (!span()) z += 0.05;
  found = {z, west, east};
  SWATHES.set(start, found);
  return found;
}

/** Along the edge of the rice still standing, facing it, east and back. */
function atEdge(id: number, seconds: number, standing: number): Place {
  const {z, west, east} = swatheFrom(riceEdge(standing) - REAP_REACH);
  const s = gone(id, seconds, east - west);
  const along = s < east - west ? s : (east - west) * 2 - s;
  return {x: west + along, z, to: [0, 1], work: 'reap'};
}

/** Seconds at one place before going to the next, where the places are
 * apart. */
const AT_EACH = 14;

function oneOf<T>(places: readonly T[], id: number, seconds: number): T {
  return places[Math.floor(seconds / AT_EACH + id * 0.37) % places.length]!;
}

/** How far from the rack's bar, or a stack's side, one stands to reach
 * it. */
export const RACK_REACH = 0.52;
export const STACK_REACH = 0.44;

/** South of the rack, before the middle of each stretch of its bar. */
const AT_RACK: readonly Place[] = PADDY_RACK.slice(1).map(([bx, bz], i) => {
  const [ax, az] = PADDY_RACK[i]!;
  const long = Math.hypot(bx - ax, bz - az);
  // Square to the bar, on its south side.
  const out: readonly [number, number] = [-(bz - az) / long, (bx - ax) / long];
  return {
    x: (ax + bx) / 2 + out[0] * RACK_REACH,
    z: (az + bz) / 2 + out[1] * RACK_REACH,
    to: [-out[0], -out[1]],
    work: 'stack',
  };
});

/** Beside each straw stack, facing it: on the side that is in the plot and
 * furthest from the other stacks, so as not to back into one. */
const AT_STACKS: readonly Place[] = PADDY_STACKS.map(stack => {
  const {x, z, half} = stack;
  const sides = (
    [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const
  ).map(([dx, dz]) => {
    const at = {
      x: x + dx * (half + STACK_REACH),
      z: z + dz * (half + STACK_REACH),
    };
    const clear = Math.min(
      ...PADDY_STACKS.filter(other => other !== stack).map(other =>
        Math.hypot(other.x - at.x, other.z - at.z),
      ),
    );
    return {...at, to: [-dx, -dz] as const, clear};
  });
  const best = sides
    .filter(side => inside(side.x, side.z, 0.3))
    .sort((a, b) => b.clear - a.clear)[0]!;
  return {x: best.x, z: best.z, to: best.to, work: 'stack'};
});

function placeAt(
  {field, standing}: NonNullable<Field['look']>,
  id: number,
  seconds: number,
): Place {
  switch (field) {
    case 'water':
    case 'seedlings':
      return inLanes(id, seconds, 'transplant');
    case 'green':
      return inLanes(id, seconds, 'weed');
    case 'ripe':
      return atEdge(id, seconds, standing);
    case 'stubble':
      return oneOf(AT_RACK, id, seconds);
    case 'frozen':
      return oneOf(AT_STACKS, id, seconds);
  }
}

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

const FLOODED = {field: 'water', standing: 1} as const;

/** Where in the field a farmer is, at `seconds`, and at what. */
export function fieldSpot(
  field: Field,
  id: number,
  seconds: number,
): FieldSpot {
  const {x, z, to, work} = placeAt(field.look ?? FLOODED, id, seconds);
  // The model is turned about its middle, then scaled to tiles.
  const c = Math.cos(field.turn);
  const sn = Math.sin(field.turn);
  const half = field.side / 2;
  return {
    x: field.x + half + (x * c + z * sn) / METRES_PER_TILE,
    y: field.y + half + (-x * sn + z * c) / METRES_PER_TILE,
    rise: PADDY_BED / METRES_PER_TILE,
    heading: Math.atan2(to[0] * c + to[1] * sn, -to[0] * sn + to[1] * c),
    work: FARMER_WORKS.indexOf(work),
  };
}
