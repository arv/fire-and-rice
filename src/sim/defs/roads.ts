import {seconds} from './time.ts';

/** Roads and paving. Task 1B owns this; how they are laid and what they cost
 * is an open question (docs/rebuild/plan.md). */

/** Walking speed on each path level, indexed by PathLevel: bare ground,
 * trail, road (guess). A road above 1 / 0.7 would break findPath's
 * heuristic (path.ts). */
export const PATH_SPEED: readonly number[] = [1, 1.15, 1.35];

/** Travel-time fields count in whole numbers: what a straight and a diagonal
 * step cost on flat bare ground (routing.ts). */
export const STEP_COST_ORTHOGONAL = 10;
export const STEP_COST_DIAGONAL = 14;

/**
 * Trails wear in where people walk. Each time somebody reaches a tile its
 * wear goes up by one; every TRAIL_PASS_TICKS the wear fades by TRAIL_FADE,
 * a tile at or above TRAIL_AT becomes a trail and one below
 * TRAIL_GONE_BELOW grows over again. With these a path walked about three
 * times a minute stays worn in (guesses).
 */
export const TRAIL_PASS_TICKS = seconds(10);
export const TRAIL_FADE = 0.92;
export const TRAIL_AT = 6;
export const TRAIL_GONE_BELOW = 2;
