/**
 * The harbour's pier. The harbour's design has no water of its own: its quay
 * fills the square, turned by quarter turns to the side the sea is on, and a
 * plank pier runs from the quay's front out over the real sea, toward the
 * tile its boats berth on (sim/sea.ts), as far as the water is deep enough
 * to be seen. At a corner of the coast it runs aslant, past the corner of
 * the square. A moored boat is drawn beside the pier's end. The sim hears
 * none of it.
 *
 * Lengths are in tiles.
 */
import {HARBOUR} from '../../tools/art/designs/buildings/harbour.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import type {Facing, Footprint} from '../sim/footprint.ts';
import type {MapView} from '../sim/map.ts';
import {berthOf} from '../sim/sea.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {
  heading,
  keepsToWater,
  onJetty,
  SEEN,
  TURN_STEP,
  type Jetty,
} from './jetty.ts';
import {doorAxes} from './piles.ts';

export const PIER_WIDTH = HARBOUR.pierWide / METRES_PER_TILE;
const QUAY_FRONT = HARBOUR.front / METRES_PER_TILE;
const DECK = HARBOUR.deck / METRES_PER_TILE;
/** The furthest a pier runs. */
const LONGEST = 3.2;
/** How far it runs on past where the water is first seen, and its least
 * length. */
const REACH = 0.7;
const LEAST = 0.9;
const STEP = 0.025;
/** How near the corner of the square a pier may brush the land beside it. */
const BRUSH = 0.3;
/** A moored boat lies this far back from the pier's end, and this far out
 * from its middle. */
const MOOR_BACK = 0.5;
const MOOR_OUT = PIER_WIDTH / 2 + 0.3;

export interface Pier {
  /** The line of the planks, from the quay. */
  line: Jetty;
  /** The sim's berth: the middle of its tile. */
  berth: {x: number; y: number};
  /** Where a boat at the berth is drawn, and the way it points. */
  moor: {x: number; y: number; heading: number};
}

function deepAt(
  map: MapView,
  p: {x: number; z: number},
  deep: number,
): boolean {
  return heightAt(map, p.x, p.z) <= WATER_SURFACE - deep;
}

function lineFrom(
  map: MapView,
  f: Footprint,
  start: {x: number; z: number},
  turn: number,
  deep: number,
  level: number,
): Jetty | null {
  const base = {turn, ...start};
  let shore = -1;
  for (let t = 0; t <= LONGEST - REACH; t += STEP) {
    if (deepAt(map, onJetty(base, t), deep)) {
      shore = t;
      break;
    }
  }
  if (shore < 0) return null;
  const length = Math.max(shore + REACH, LEAST);
  for (let t = shore; t <= length; t += STEP) {
    if (!deepAt(map, onJetty(base, t), deep)) return null;
  }
  if (!keepsToWater(map, f, base, length, PIER_WIDTH / 2, BRUSH)) return null;
  return {...base, length, shore, level, stage: start};
}

/**
 * The pier of a harbour on `f` whose floor is at `floor`, or null where the
 * sea cannot be reached. `side` is the side the quay's front is turned to.
 */
export function fitPier(
  map: MapView,
  f: Footprint,
  side: Facing,
  floor: number,
): Pier | null {
  const at = berthOf(map, f);
  if (at < 0) return null;
  const berth = {x: (at % map.size) + 0.5, y: Math.floor(at / map.size) + 0.5};
  const {out, along} = doorAxes(side);
  const cx = f.x + f.side / 2;
  const cz = f.y + f.side / 2;
  const level = Math.max(floor + DECK, WATER_SURFACE + 0.12);
  // How far along the quay's front the berth lies.
  const across = (berth.x - cx) * along[0] + (berth.y - cz) * along[1];
  const most = QUAY_FRONT - PIER_WIDTH / 2 - 0.05;
  const from = (a: number): {x: number; z: number} => ({
    x: cx + out[0] * QUAY_FRONT + along[0] * a,
    z: cz + out[1] * QUAY_FRONT + along[1] * a,
  });
  const straight = Math.atan2(out[0], out[1]);
  const starts = [
    Math.max(-most, Math.min(most, across)),
    // At the very end of the front, for a pier that runs aslant past the
    // corner of the square.
    Math.sign(across) * (QUAY_FRONT - 0.05),
    0,
  ];
  for (const deep of [SEEN, 0.13, 0]) {
    for (const a of starts) {
      const start = from(a);
      // Toward the berth, in the steps a jetty turns by; then either way.
      const toBerth = Math.atan2(berth.x - start.x, berth.y - start.z);
      const off =
        Math.round(
          Math.atan2(
            Math.sin(toBerth - straight),
            Math.cos(toBerth - straight),
          ) / TURN_STEP,
        ) * TURN_STEP;
      for (const turn of [off, 0, off - TURN_STEP, off + TURN_STEP]) {
        if (Math.abs(turn) > Math.PI / 2 - 0.2) continue;
        const line = lineFrom(map, f, start, straight + turn, deep, level);
        if (line) return {line, berth, moor: mooring(map, line, berth)};
      }
    }
  }
  return null;
}

/** Beside the pier near its end, on the side with the deeper water; the
 * berth's side on a tie. */
function mooring(
  map: MapView,
  line: Jetty,
  berth: {x: number; y: number},
): Pier['moor'] {
  const d = heading(line.turn);
  const toBerth = (berth.x - line.x) * d.z - (berth.y - line.z) * d.x;
  const first = toBerth < 0 ? -1 : 1;
  let best = first;
  let deepest = Infinity;
  for (const hand of [first, -first]) {
    const p = onJetty(line, line.length - MOOR_BACK, hand * MOOR_OUT);
    const bed = heightAt(map, p.x, p.z);
    if (bed < deepest - 0.03) {
      deepest = bed;
      best = hand;
    }
  }
  const p = onJetty(line, line.length - MOOR_BACK, best * MOOR_OUT);
  return {x: p.x, y: p.z, heading: line.turn};
}

/** The pier a boat at (x, y) is moored at, if it lies at one's berth. */
export function pierAt(
  piers: readonly Pier[],
  x: number,
  y: number,
): Pier | null {
  for (const pier of piers) {
    if (Math.hypot(pier.berth.x - x, pier.berth.y - y) < 0.3) return pier;
  }
  return null;
}
