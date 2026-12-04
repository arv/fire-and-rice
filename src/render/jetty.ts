/**
 * How a fishery stands, and its jetty. The hut's design has no water and no
 * ground of its own: it is a plank stage on piles. It turns, whole, until its
 * door looks out over the real lake, river or sea, and moves on its tile up to
 * the bank; a jetty as long as that shore needs runs level from the stage out
 * over the water. As in the first game, the turn goes in steps of 15 degrees,
 * so that a hut on a slanting shore stands square to its jetty. The sim hears
 * none of it: carriers come to its door tile, which is always where it was.
 *
 * Lengths are in tiles.
 */
import {STAGE} from '../../tools/art/designs/buildings/fishery.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {inBounds, tileIdx} from '../shared/grid.ts';
import type {Facing, Footprint} from '../sim/footprint.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {doorAxes} from './piles.ts';

/** The stage in the hut's own frame, before the turn: half its width, and
 * how far it goes back from the middle and forward to the jetty. */
export const STAGE_HALF = STAGE.wide / 2 / METRES_PER_TILE;
export const STAGE_BACK = STAGE.back / METRES_PER_TILE;
export const STAGE_FRONT = STAGE.front / METRES_PER_TILE;
export const JETTY_WIDTH = 0.24;
/** One step of the hut's turn. */
export const TURN_STEP = Math.PI / 12;
/** The furthest from the middle of the hut's tile a jetty's tip lies. */
const LONGEST = 2.5;
/** The least a jetty stands out past the stage. */
const LEAST_OUT = 0.4;
/**
 * How far the bed lies under the surface where the water is first seen. The
 * art's water (art/water.ts) thins to nothing at its bank, well out from
 * where the ground goes under: its line of foam is about here.
 */
export const SEEN = 0.19;
const STEP = 0.025;
/** The furthest the hut moves from the middle of its tile towards the bank,
 * and how far its stage then stands out past where the ground goes under. */
const MOST_SLIDE = 0.35;
const OVER_BANK = 0.1;
/** How far past the edge of its tile the stage may stand over land. */
const STAGE_PAST_TILE = 0.1;
/** The planks over the highest ground under them, and at least this far
 * over the water. */
const CLEAR = 0.02;
export const OVER_WATER = 0.12;
/** How near its own tile's corner a deck may brush the land beside it: the
 * only way to water that lies cornerwise. */
const CORNER_CENTRE = 0.1;
/** Water beside the planks is looked for this far out from their middle. */
const FLANK = 0.4;
/** The least room between the middles of two jetties. */
const APART = 0.4;

/** Where a fishery's stage stands: the middle of the model, and the height
 * of its planks. */
export interface Stage {
  turn: number;
  x: number;
  z: number;
  level: number;
}

export interface Jetty {
  /** The hut's turn, as three turns a model about the up axis: 0 faces
   * south. */
  turn: number;
  /** The landward end, at the front of the stage. */
  x: number;
  z: number;
  /** From the landward end to the tip. */
  length: number;
  /** From the landward end to where the water is first seen. */
  shore: number;
  /** The height of its planks, and of the stage's. */
  level: number;
  /** The middle of the hut's model. */
  stage: {x: number; z: number};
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

/** The stage's corners and the points between, for a hut standing at
 * (x, z). */
function stagePoints(
  turn: number,
  x: number,
  z: number,
): {x: number; z: number}[] {
  const points: {x: number; z: number}[] = [];
  for (let i = 0; i <= 4; i++) {
    for (let k = 0; k <= 4; k++) {
      points.push(
        onJetty(
          {turn, x, z},
          -STAGE_BACK + ((STAGE_BACK + STAGE_FRONT) * i) / 4,
          -STAGE_HALF + (STAGE_HALF * 2 * k) / 4,
        ),
      );
    }
  }
  return points;
}

/** Whether a stage stands over its own tile and water only, give or take
 * what any building's corners overhang. */
function stageFits(
  map: JettyMap,
  f: Footprint,
  points: readonly {x: number; z: number}[],
): boolean {
  return points.every(p => {
    const x = Math.floor(p.x);
    const y = Math.floor(p.z);
    if (!inBounds(x, y, map.size)) return false;
    if (map.terrain[tileIdx(x, y, map.size)] === Terrain.water) return true;
    const out = Math.max(
      f.x - p.x,
      p.x - f.x - f.side,
      f.y - p.z,
      p.z - f.y - f.side,
    );
    return out <= STAGE_PAST_TILE;
  });
}

/** The height of planks that clear the ground under all of `points`. */
function levelOver(
  map: JettyMap,
  points: readonly {x: number; z: number}[],
): number {
  let level = WATER_SURFACE + OVER_WATER;
  for (const p of points) {
    level = Math.max(level, heightAt(map, p.x, p.z) + CLEAR);
  }
  return level;
}

/** A stage in the middle of its tile: where no jetty fits. */
export function stageAt(map: JettyMap, f: Footprint, turn: number): Stage {
  const x = f.x + f.side / 2;
  const z = f.y + f.side / 2;
  return {turn, x, z, level: levelOver(map, stagePoints(turn, x, z))};
}

/** Whether every part of a deck is over its building's own tiles or over
 * water tiles, so that it crosses no ground where anything is built or
 * walks. It may brush the land past a corner of the building. */
export function keepsToWater(
  map: JettyMap,
  f: Footprint,
  j: Pick<Jetty, 'turn' | 'x' | 'z'>,
  length: number,
  half = JETTY_WIDTH / 2,
  brush = CORNER_CENTRE,
): boolean {
  for (let t = 0; t <= length; t += STEP) {
    for (const across of [-half, 0, half]) {
      const p = onJetty(j, t, across);
      const x = Math.floor(p.x);
      const y = Math.floor(p.z);
      if (x >= f.x && y >= f.y && x < f.x + f.side && y < f.y + f.side) {
        continue;
      }
      if (!inBounds(x, y, map.size)) return false;
      if (map.terrain[tileIdx(x, y, map.size)] === Terrain.water) continue;
      const toCorner = Math.hypot(
        p.x - (p.x < f.x + f.side / 2 ? f.x : f.x + f.side),
        p.z - (p.z < f.y + f.side / 2 ? f.y : f.y + f.side),
      );
      if (toCorner > (across === 0 ? brush : brush + half)) return false;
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
  const centre = {turn, x: f.x + f.side / 2, z: f.y + f.side / 2};
  // From the middle of the tile: where the ground goes under, and where the
  // water is deep enough.
  let bank = -1;
  let shore = -1;
  for (let t = 0; t <= LONGEST - reach; t += STEP) {
    const p = onJetty(centre, t);
    if (bank < 0 && wet(map, p.x, p.z)) bank = t;
    if (wet(map, p.x, p.z, deep)) {
      shore = t;
      break;
    }
  }
  if (shore < 0) return null;
  // The hut goes as near the bank as its tile lets it.
  let slide = Math.min(MOST_SLIDE, Math.max(0, bank - STAGE_FRONT + OVER_BANK));
  let stage = onJetty(centre, slide);
  let points = stagePoints(turn, stage.x, stage.z);
  while (slide > 0 && !stageFits(map, f, points)) {
    slide = Math.max(0, slide - STEP);
    stage = onJetty(centre, slide);
    points = stagePoints(turn, stage.x, stage.z);
  }
  const from = slide + STAGE_FRONT;
  const tip = Math.max(shore + reach, from + LEAST_OUT);
  // As deep all the way from the bank to the tip: no land in between.
  for (let t = Math.max(shore, from); t <= tip; t += STEP) {
    const p = onJetty(centre, t);
    if (!wet(map, p.x, p.z, deep)) return null;
  }
  const base = {turn, ...onJetty(centre, from)};
  const length = tip - from;
  if (!keepsToWater(map, f, base, length)) return null;
  for (let t = 0; t <= length; t += STEP) points.push(onJetty(base, t));
  return {
    ...base,
    length,
    shore: Math.max(0, shore - from),
    level: levelOver(map, points),
    stage,
  };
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
      // The tip's distance from the middle of the tile.
      const far = Math.hypot(j.stage.x - f.x - 0.5, j.stage.z - f.y - 0.5);
      const cost =
        (aim === null ? 0 : angleGap(turn, aim)) + far + STAGE_FRONT + j.length;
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
