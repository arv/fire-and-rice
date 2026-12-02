import {seconds} from './time.ts';
import {WALK_SPEED} from './units.ts';

/** Roads and paving. Task 1B owns this; how they are laid and what they cost
 * is an open question (docs/rebuild/plan.md). */

/** Walking speed on each path level, indexed by PathLevel: bare ground,
 * trail, road (guess). A road above 1 / 0.7 would break findPath's
 * heuristic (path.ts). */
export const PATH_SPEED: readonly number[] = [1, 1.15, 1.35];

/**
 * How much faster than bare ground a trail counts when a route is chosen
 * (routing.ts), against the 1.15 it is really walked at: at 1.25 a walker
 * goes a little out of the way to use a track somebody else has worn, which
 * is what keeps two tracks from running side by side. A step on a trail then
 * counts 8 straight and 11 aslant, bare ground 10 and 14, a road 7 and 10,
 * so a road still draws more than a trail. At 1.15 neighbouring tracks
 * joined far less often (measured on test walks).
 */
export const TRAIL_ROUTE_PULL = 1.25;

/** Travel-time fields count in whole numbers: what a straight and a diagonal
 * step cost on flat bare ground (routing.ts). */
export const STEP_COST_ORTHOGONAL = 10;
export const STEP_COST_DIAGONAL = 14;

/**
 * Trails wear in where people walk. Each time somebody reaches a tile its
 * wear goes up by one; every TRAIL_PASS_TICKS the wear fades by TRAIL_FADE,
 * a tile at or above TRAIL_AT becomes a trail and one below
 * TRAIL_GONE_BELOW grows over again. With these a path walked about three
 * times a minute stays worn in (guesses). The fading keeps time with the
 * walking, ten seconds at 1.5 tiles a second, so that a slower walk wears the
 * same trails for the same comings and goings.
 */
export const TRAIL_PASS_TICKS = Math.round(seconds(10) * (1.5 / WALK_SPEED));
export const TRAIL_FADE = 0.92;
export const TRAIL_AT = 6;
export const TRAIL_GONE_BELOW = 2;
