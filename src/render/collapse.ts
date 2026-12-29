/**
 * How a building comes down, as the view draws it. The sim's building is
 * gone the moment it is pulled down or lost; the view lets its model settle
 * into the ground for a second or so first (buildings.ts), under a cloud of
 * dust (art/dust.ts). Nothing here is the sim's: it is all drawing, and
 * nothing of it is read back.
 *
 * Two ways to go. A building its owner pulled down is taken apart in order:
 * it shudders, then sinks straight, a little askew. One that fell in a fight
 * is rougher: it shakes harder, leans further and drops lower on the way, and
 * its cloud is darker. The difference is meant to be felt, not announced.
 */
import {ease} from '../shared/math.ts';

export type CollapseStyle = 'orderly' | 'rough';

/** How long each takes, seconds. */
export const collapseSeconds: Readonly<Record<CollapseStyle, number>> = {
  orderly: 1.15,
  rough: 1.4,
};

interface Manner {
  /** Greatest lean, radians. */
  tilt: number;
  /** How far the height is squashed by the end, share of it. */
  squash: number;
  /** Greatest shake, tiles. */
  shake: number;
}

const MANNERS: Readonly<Record<CollapseStyle, Manner>> = {
  orderly: {tilt: 0.06, squash: 0.25, shake: 0.016},
  rough: {tilt: 0.15, squash: 0.4, shake: 0.03},
};

/** The share of the time the building only shudders in. */
const SHUDDER = 0.22;

/** A building's end as the events tell it: where it stood (the middle of its
 * footprint, in tiles) and whether its owner pulled it down. */
export interface BuildingEnd {
  x: number;
  y: number;
  demolished: boolean;
}

/** The look its owner's demolition gets, and a fight's: nobody saying is a
 * fight, which is what a rival's building going down is, from here. */
export function collapseStyle(demolished: boolean | undefined): CollapseStyle {
  return demolished === true ? 'orderly' : 'rough';
}

/** Whether the end at (x, y) was a demolition, by the news: undefined when
 * no news named it. */
export function demolishedAt(
  ends: readonly BuildingEnd[],
  x: number,
  y: number,
): boolean | undefined {
  for (const end of ends) {
    if (Math.abs(end.x - x) < 0.01 && Math.abs(end.y - y) < 0.01) {
      return end.demolished;
    }
  }
  return undefined;
}

/** Whether a building that has left the roster is drawn coming down. Only a
 * finished building, and only one the viewer could see: the fog's rule is
 * kept (a rival's end in the dark is not announced by a cloud of dust), and
 * a field, being dug into the ground, has no walls to bring down. */
export function showsCollapse(b: {
  built: boolean;
  field: boolean;
  seen: boolean;
}): boolean {
  return b.built && !b.field && b.seen;
}

/** How far built a site was last shown for its finish to be the next news. */
const NEARLY_BUILT = 0.9;

/** Whether a building is drawn being finished: the last of the work done
 * while the viewer looks on. The ground may come into sight a moment before
 * the news of what stands on it, so a site last shown far from done was
 * finished out of sight, whenever that was. */
export function showsFinish(b: {
  site: boolean;
  build01: number;
  built: boolean;
  field: boolean;
  seen: boolean;
}): boolean {
  return b.site && b.build01 >= NEARLY_BUILT && b.built && !b.field && b.seen;
}

/** Where the model is, `seconds` into its fall. */
export interface CollapsePose {
  /** How far down it has gone, 0..1 of the drop that takes it below the
   * ground. */
  sink: number;
  /** Its lean, radians, about the middle of its footprint. */
  tiltX: number;
  tiltZ: number;
  /** Its height, as a share of what it was. */
  squash: number;
  /** How far it is shaken off its spot, tiles. */
  shakeX: number;
  shakeZ: number;
  done: boolean;
}

/** One building's own numbers, 0..1, from its seed. */
function unit(seed: number, salt: number): number {
  let h =
    Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** The pose `seconds` into a fall of this style, written into `out`, which
 * is returned: it is asked for every building every frame. */
export function collapsePose(
  style: CollapseStyle,
  seconds: number,
  seed: number,
  out: CollapsePose,
): CollapsePose {
  const manner = MANNERS[style];
  const total = collapseSeconds[style];
  const t = Math.min(1, Math.max(0, seconds / total));
  // Still, then a shudder, then the drop: slow at first, quickening.
  const u = Math.min(1, Math.max(0, (t - SHUDDER * 0.6) / (1 - SHUDDER * 0.6)));
  const sink = t >= 1 ? 1 : u * u;
  // The shake builds through the shudder and is gone as the drop takes over.
  const rise = Math.min(1, t / SHUDDER);
  const fade = 1 - ease(Math.min(1, Math.max(0, (t - SHUDDER) / 0.5)));
  const amount = t >= 1 ? 0 : manner.shake * rise * fade;
  const phase = seconds * 58;
  const lean = ease(Math.min(1, Math.max(0, (t - 0.08) / 0.92)));
  const angle = unit(seed, 1) * Math.PI * 2;
  const heel = manner.tilt * (0.55 + 0.45 * unit(seed, 2));
  out.sink = sink;
  out.tiltX = Math.sin(angle) * heel * lean + 0;
  out.tiltZ = Math.cos(angle) * heel * lean + 0;
  out.squash = 1 - manner.squash * sink;
  out.shakeX = Math.sin(phase + unit(seed, 3) * 6.2832) * amount + 0;
  out.shakeZ = Math.cos(phase * 1.31 + unit(seed, 4) * 6.2832) * amount + 0;
  out.done = t >= 1;
  return out;
}
