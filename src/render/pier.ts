/**
 * The harbour's jetty. The harbour's design has no water and no quay of its
 * own. It is turned by quarter turns to the side the sea is on, and a plank
 * jetty runs from its yard across the bank and out over the real sea, toward
 * the tile its boats berth on (sim/sea.ts), to where the water is deep
 * enough to be seen, and well on. There it bends, as the first design's
 * did: a boat at the sim's berth is drawn lying along the outside of the
 * bend. At a corner of the
 * coast the jetty runs aslant, past the corner of the square. The sim hears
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
/** Where the jetty starts, from the middle of the square toward the sea:
 * back from the bank, where the ground is still level. */
const START = HARBOUR.start / METRES_PER_TILE;
/** The furthest along the square's seaward side it starts, and where a jetty
 * that runs aslant past the corner starts. */
const MOST_ASIDE = 1.2;
const BY_CORNER = 1.28;
/** The furthest a jetty runs. */
const LONGEST = 4.8;
/** How far it runs on past where the water is first seen: room for the
 * berth, and the arm across its end. */
const REACH = 1.7;
const STEP = 0.025;
/** How near the corner of the square a jetty may brush the land beside it. */
const BRUSH = 0.3;
/** The arm across the end of the jetty, from its side. */
const ARM = 2;
/** A boat in the berth lies this far along the arm from the jetty's side:
 * clear of the corner. */
const BERTH_ALONG = 1.1;
/** The planks over the ground where the jetty starts, and at least this far
 * over the water. */
const CLEAR = 0.04;
const OVER_WATER = 0.14;
/** Without an arm, a boat lies this far back from the jetty's end. */
const MOOR_BACK = 0.5;
/** A boat lies this far out from the planks beside it. */
const MOOR_OUT = 0.42;

export interface Pier {
  /** The line of the planks, from the yard. */
  line: Jetty;
  /** The arm across its end, round the berth, where there is water for it. */
  arm: Jetty | null;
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
  const length = shore + REACH;
  for (let t = shore; t <= length; t += STEP) {
    if (!deepAt(map, onJetty(base, t), deep)) return null;
  }
  if (!keepsToWater(map, f, base, length, PIER_WIDTH / 2, BRUSH)) return null;
  const level = Math.max(
    heightAt(map, start.x, start.z) + CLEAR,
    WATER_SURFACE + OVER_WATER,
  );
  return {...base, length, shore, level, stage: start};
}

/** The arm across a jetty's end to one hand, if it would lie over water. */
function armTo(
  map: MapView,
  f: Footprint,
  line: Jetty,
  hand: number,
): Jetty | null {
  const half = PIER_WIDTH / 2;
  const base = {
    turn: line.turn - (hand * Math.PI) / 2,
    ...onJetty(line, line.length - half, hand * half),
  };
  for (let t = 0; t <= ARM; t += STEP) {
    if (!deepAt(map, onJetty(base, t), 0.08)) return null;
  }
  if (!keepsToWater(map, f, base, ARM, half, 0)) return null;
  return {...base, length: ARM, shore: 0, level: line.level, stage: line.stage};
}

/**
 * The jetty of a harbour on `f`, or null where the sea cannot be reached.
 * `side` is the side the harbour is turned to.
 */
export function fitPier(map: MapView, f: Footprint, side: Facing): Pier | null {
  const at = berthOf(map, f);
  if (at < 0) return null;
  const berth = {x: (at % map.size) + 0.5, y: Math.floor(at / map.size) + 0.5};
  const {out, along} = doorAxes(side);
  const cx = f.x + f.side / 2;
  const cz = f.y + f.side / 2;
  // How far along the square's seaward side the berth lies.
  const across = (berth.x - cx) * along[0] + (berth.y - cz) * along[1];
  const from = (forward: number, aside: number): {x: number; z: number} => ({
    x: cx + out[0] * forward + along[0] * aside,
    z: cz + out[1] * forward + along[1] * aside,
  });
  const straight = Math.atan2(out[0], out[1]);
  const starts = [
    from(START, Math.max(-MOST_ASIDE, Math.min(MOST_ASIDE, across))),
    // By the corner of the square, for a jetty that runs aslant past it.
    from(BY_CORNER, Math.sign(across) * BY_CORNER),
    from(START, 0),
  ];
  for (const deep of [SEEN, 0.13, 0]) {
    for (const start of starts) {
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
        const line = lineFrom(map, f, start, straight + turn, deep);
        if (line) return berthed(map, f, line, berth);
      }
    }
  }
  return null;
}

/** A jetty with its arm and its boat's place: the arm to the hand with the
 * deeper water, the berth's own hand on a tie. */
function berthed(
  map: MapView,
  f: Footprint,
  line: Jetty,
  berth: {x: number; y: number},
): Pier {
  const d = heading(line.turn);
  const toBerth = (berth.x - line.x) * d.z - (berth.y - line.z) * d.x;
  const first = toBerth < 0 ? -1 : 1;
  const half = PIER_WIDTH / 2;
  let hand = first;
  let deepest = Infinity;
  for (const h of [first, -first]) {
    const p = onJetty(line, line.length - MOOR_BACK, h * (half + MOOR_OUT));
    const bed = heightAt(map, p.x, p.z);
    if (bed < deepest - 0.03) {
      deepest = bed;
      hand = h;
    }
  }
  const arm = armTo(map, f, line, hand) ?? armTo(map, f, line, -hand);
  if (!arm) {
    // Beside the end of the planks, pointing the way they run.
    const p = onJetty(line, line.length - MOOR_BACK, hand * (half + MOOR_OUT));
    return {line, arm, berth, moor: {x: p.x, y: p.z, heading: line.turn}};
  }
  // Outside the bend: beside the arm, on its seaward side, with open water
  // all about it.
  const p = onJetty(arm, BERTH_ALONG, half + MOOR_OUT);
  const landward = onJetty(arm, BERTH_ALONG, -(half + MOOR_OUT));
  const back = (q: {x: number; z: number}): number =>
    (q.x - line.x) * d.x + (q.z - line.z) * d.z;
  const lie = back(p) > back(landward) ? p : landward;
  return {line, arm, berth, moor: {x: lie.x, y: lie.z, heading: arm.turn}};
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
