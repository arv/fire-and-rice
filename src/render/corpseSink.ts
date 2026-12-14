/**
 * How a body leaves the field, as the view draws it. The sim keeps the dead
 * CORPSE_TICKS and then drops them; the view lets each lie a while after its
 * fall and then sink into the ground, so that it is under the earth by the
 * time the sim lets it go rather than winking out where it lay. Nothing here
 * is the sim's: it is all drawing.
 *
 * Timed by the sim's own clock, not the frames': a slow screen draws fewer
 * frames, and a body timed by them would still be lying there when the sim
 * dropped it.
 */

import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {seconds} from '../sim/defs/time.ts';
import {CORPSE_TICKS} from '../sim/world.ts';

/** Ticks the sinking takes. */
export const SINK_TICKS = seconds(1.6);

/** Ticks before the sim drops the body that it is under already: it may be
 * seen to die a publish late, and dropped a publish early. */
const SINK_SPARE = seconds(0.3);

/** Ticks after death the sinking starts. */
export const SINK_FROM = CORPSE_TICKS - SINK_SPARE - SINK_TICKS;

/** How deep a body goes, in tiles: a horse on its side is out of sight. */
export const SINK_DEPTH = 1.4 / METRES_PER_TILE;

/** How far below its floor a body is drawn, in tiles, `ticks` sim ticks after
 * it fell: none while it lies, then slowly at first and faster as the ground
 * takes it, all the way under by the end. */
export function corpseSink(ticks: number): number {
  const t = (ticks - SINK_FROM) / SINK_TICKS;
  if (!(t > 0)) return 0;
  if (t >= 1) return SINK_DEPTH;
  return SINK_DEPTH * t * t;
}
