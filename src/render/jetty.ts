/**
 * The fishery's jetty, and which way the hut is turned to run it. The hut's
 * design has no water of its own: it turns, whole, until its door looks out
 * over the real lake, river or sea, and a jetty as long as that shore needs
 * runs from the door out over it. As in the first game, the turn goes in
 * steps of 15 degrees, so that a hut on a slanting shore stands square to
 * its jetty. The sim hears none of it: carriers come to its door tile, which
 * is always where it was.
 *
 * Lengths are in tiles.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import type {Facing, Footprint} from '../sim/footprint.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {doorAxes} from './piles.ts';

/** Where the jetty starts in the hut's own frame, before the turn: x across
 * from the middle of the tile, to the door; z out from the middle. */
export const JETTY_ACROSS = 0;
export const JETTY_FROM = -0.05;
export const JETTY_WIDTH = 0.24;
/** One step of the hut's turn. */
export const TURN_STEP = Math.PI / 12;
/** The furthest a jetty runs from its start. */
const LONGEST = 2.5;
/** The least a jetty stands out past the yard, which would else hide it
 * where the water comes right up to the hut. */
const LEAST_OUT = 0.6;
/**
 * How far the bed lies under the surface where the water is first seen. The
 * art's water (art/water.ts) thins to nothing at its bank, well out from
 * where the ground goes under: its line of foam is about here.
 */
const SEEN = 0.19;
const STEP = 0.025;
/** How far from the middle of the hut's tile the deck stays level with the
 * yard: just past the footing under the floor. */
const YARD = 0.44;
/** The planks over the floor or the ground. */
const CLEAR = 0.035;
/** The planks over the water. */
export const DECK_OVER_WATER = 0.07;
/** The steepest the deck comes down: rise over run. */
const SLOPE = 0.7;
/** How near its own tile's corner a deck may brush the land beside it: the
 * only way to water that lies cornerwise. */
const CORNER_CENTRE = 0.1;
const CORNER_EDGE = 0.2;
/** Water beside the planks is looked for this far out from their middle. */
const FLANK = 0.4;
/** The least room between the middles of two jetties. */
const APART = 0.4;

export interface Jetty {
  /** The hut's turn, as three turns a model about the up axis: 0 faces
   * south. */
  turn: number;
  /** The landward end. */
  x: number;
  z: number;
  /** From the landward end to the tip. */
  length: number;
  /** From the landward end to where the drawn water starts. */
  shore: number;
}

/** What the fit reads: the shape of the ground and where the water is,
 * neither of which a match changes but where a site is levelled. */
export type JettyMap = Pick<MapView, 'size' | 'height' | 'terrain'>;

/**
 * How much a jetty gives up, in turn, until one fits: room from the jetties
 * near by, then planking out past the bank, then water deep enough to be
 * seen. `deep` is how far under the surface the bed lies from the bank out.
 */
const PASSES = [
  {deep: SEEN, reach: 0.4, apart: true},
  {deep: SEEN, reach: 0.2, apart: true},
  {deep: 0.13, reach: 0.3, apart: true},
  {deep: SEEN, reach: 0.4, apart: false},
  {deep: 0.13, reach: 0.2, apart: false},
  // A pond or a stream too shallow to show much.
  {deep: 0, reach: 0.5, apart: false},
] as const;

/** The way a turn looks: south turned by it. */
export function heading(turn: number): {x: number; z: number} {
  return {x: Math.sin(turn), z: Math.cos(turn)};
}

/** The point `along` a jetty, `across` from its middle. */
export function onJetty(
  j: Pick<Jetty, 'turn' | 'x' | 'z'>,
  along: number,
  across = 0,
): {x: number; z: number} {
  const d = heading(j.turn);
  return {
    x: j.x + d.x * along + d.z * across,
    z: j.z + d.z * along - d.x * across,
  };
}

function landwardEnd(f: Footprint, turn: number): {x: number; z: number} {
  const centre = {turn, x: f.x + f.side / 2, z: f.y + f.side / 2};
  return onJetty(centre, JETTY_FROM, JETTY_ACROSS);
}

/** Whether every part of the deck is over the hut's own tile or over water
 * tiles, so that it crosses no ground where anything is built or walks. */
function keepsToWater(
  map: JettyMap,
  f: Footprint,
  j: Pick<Jetty, 'turn' | 'x' | 'z'>,
  length: number,
): boolean {
  const half = JETTY_WIDTH / 2;
  for (let t = 0; t <= length; t += STEP) {
    for (const across of [-half, 0, half]) {
      const p = onJetty(j, t, across);
      const x = Math.floor(p.x);
      const y = Math.floor(p.z);
      if (x === f.x && y === f.y) continue;
      if (!inBounds(x, y, map.size)) return false;
      if (map.terrain[tileIdx(x, y, map.size)] === Terrain.water) continue;
      const toCorner = Math.hypot(
        p.x - (p.x < f.x + 0.5 ? f.x : f.x + 1),
        p.z - (p.z < f.y + 0.5 ? f.y : f.y + 1),
      );
      if (toCorner > (across === 0 ? CORNER_CENTRE : CORNER_EDGE)) return false;
    }
  }
  return true;
}

function wet(map: JettyMap, x: number, z: number, deeper = 0): boolean {
  return heightAt(map, x, z) <= WATER_SURFACE - deeper;
}

/** Which way the water round a hut opens: each wet point on three rings
 * votes with its direction. Null where the votes cancel. */
function waterAim(map: JettyMap, cx: number, cz: number): number | null {
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < 24; i++) {
    const d = heading(i * TURN_STEP);
    for (const r of [0.6, 1, 1.5]) {
      if (wet(map, cx + d.x * r, cz + d.z * r)) {
        sx += d.x;
        sz += d.z;
      }
    }
  }
  return Math.hypot(sx, sz) < 1 ? null : Math.atan2(sx, sz);
}

function angleGap(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

/** Whether two jetties come too near each other, or cross. */
function tooNear(a: Jetty, b: Jetty): boolean {
  for (let s = 0; s <= a.length; s += 0.1) {
    const p = onJetty(a, s);
    for (let t = 0; t <= b.length; t += 0.1) {
      const q = onJetty(b, t);
      if (Math.hypot(p.x - q.x, p.z - q.z) < APART) return true;
    }
  }
  return false;
}

/** A jetty at one turn that reaches water and stays over it, or null. */
function jettyAt(
  map: JettyMap,
  f: Footprint,
  turn: number,
  reach: number,
  deep: number,
): Jetty | null {
  const base = {turn, ...landwardEnd(f, turn)};
  let shore = -1;
  for (let t = 0; t <= LONGEST - reach; t += STEP) {
    const p = onJetty(base, t);
    if (wet(map, p.x, p.z, deep)) {
      shore = t;
      break;
    }
  }
  if (shore < 0) return null;
  const length = Math.max(shore + reach, yardEnd() + LEAST_OUT);
  // As deep all the way from the bank to the tip: no land in between.
  for (let t = shore; t <= length; t += STEP) {
    const p = onJetty(base, t);
    if (!wet(map, p.x, p.z, deep)) return null;
  }
  if (!keepsToWater(map, f, base, length)) return null;
  return {...base, length, shore};
}

/** How many of four points beside the planks, over the water, are wet. */
function flanks(map: JettyMap, j: Jetty): number {
  let n = 0;
  for (const share of [0.4, 0.95]) {
    const along = j.shore + (j.length - j.shore) * share;
    for (const across of [-FLANK, FLANK]) {
      const p = onJetty(j, along, across);
      if (wet(map, p.x, p.z)) n++;
    }
  }
  return n;
}

/**
 * The jetty of a fishery on `f`, or null where none can reach water. `taken`
 * are the jetties of older fisheries near by, to be kept clear of.
 *
 * Open water beside the planks comes first; then the aim nearest the way the
 * water opens, weighed against the length of the jetty.
 */
export function fitJetty(
  map: JettyMap,
  f: Footprint,
  taken: readonly Jetty[] = [],
): Jetty | null {
  const aim = waterAim(map, f.x + f.side / 2, f.y + f.side / 2);
  for (const pass of PASSES) {
    let best: Jetty | null = null;
    let bestFlanks = -1;
    let bestCost = Infinity;
    for (let step = 0; step < 24; step++) {
      const turn = step * TURN_STEP;
      const j = jettyAt(map, f, turn, pass.reach, pass.deep);
      if (!j) continue;
      if (pass.apart && taken.some(other => tooNear(j, other))) continue;
      const n = flanks(map, j);
      const cost = (aim === null ? 0 : angleGap(turn, aim)) + j.length;
      if (n > bestFlanks || (n === bestFlanks && cost < bestCost - 1e-6)) {
        best = j;
        bestFlanks = n;
        bestCost = cost;
      }
    }
    if (best) return best;
  }
  return null;
}

/** How far along a jetty the yard ends. */
export function yardEnd(): number {
  // The yard turns with the jetty, so this is the same at every turn.
  return YARD - JETTY_FROM;
}

/**
 * The height of the planks `along` a jetty from a hut whose floor is at
 * `floor`: level with the yard, then down to just over the water, never
 * under the ground.
 */
export function deckHeight(
  map: JettyMap,
  f: Footprint,
  j: Jetty,
  floor: number,
  along: number,
): number {
  const p = onJetty(j, along);
  const cx = f.x + f.side / 2;
  const cz = f.y + f.side / 2;
  const top = floor + CLEAR;
  const leaves = yardEnd();
  if (along <= leaves) return top;
  const onOwnGround =
    Math.max(Math.abs(p.x - cx), Math.abs(p.z - cz)) < f.side / 2;
  return Math.max(
    WATER_SURFACE + DECK_OVER_WATER,
    top - SLOPE * (along - leaves),
    // Out on the water's tile the ground may still be dry.
    onOwnGround ? -Infinity : heightAt(map, p.x, p.z) + CLEAR,
  );
}

/** The side to face where no jetty fits: the one with most water, the
 * door's own on a tie. Water square against a side counts for more than
 * both its corners. */
export function waterSide(
  map: JettyMap,
  f: Footprint,
  facing: Facing,
): Facing | null {
  let best: Facing | null = null;
  let most = 0;
  for (const side of [facing, 0, 1, 3, 2] as const) {
    const {out, along} = doorAxes(side);
    let score = 0;
    for (const [step, worth] of [
      [0, 3],
      [-1, 1],
      [1, 1],
    ] as const) {
      const x = f.x + out[0] + along[0] * step;
      const y = f.y + out[1] + along[1] * step;
      if (!inBounds(x, y, map.size)) continue;
      if (map.terrain[tileIdx(x, y, map.size)] === Terrain.water) {
        score += worth;
      }
    }
    if (score > most) {
      best = side;
      most = score;
    }
  }
  return best;
}
