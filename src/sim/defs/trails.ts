import {seconds} from './time.ts';
import {WALK_SPEED} from './units.ts';

/** Trails: the only paths there are. Nobody lays a road. */

/** Walking speed on each path level, indexed by PathLevel (guesses). A faint
 * track is no quicker than grass. None may go above 1 / 0.7, which would
 * break findPath's heuristic (path.ts). */
export const PATH_SPEED: readonly number[] = [1, 1, 1.15, 1.25];

/**
 * How much faster than bare ground each path level counts when a route is
 * chosen (routing.ts), against the speed it is really walked at. A walker
 * goes a little out of its way to follow where others have gone, and further
 * the more worn the way is, which is what gathers the comings and goings
 * between many places onto a few shared trails instead of a track for every
 * pair. A step then counts 10, 9, 7 and 6 straight, and 14, 13, 10 and 9
 * aslant. At less than this for a trail, two tracks two tiles apart ran
 * side by side for as long as they went the same way (trails.test.ts).
 * Already a faint track counts, so that the second walker follows the first
 * before there is a trail to follow: without that, two who each walk too
 * seldom to wear a trail alone never come together to wear one between
 * them. It has a price: about a twentieth on the mean tick of a town of 500
 * carriers (measured), with the slowest tick as it was.
 */
export const ROUTE_PULL: readonly number[] = [1, 1.1, 1.4, 1.6];

/** Travel-time fields count in whole numbers: what a straight and a diagonal
 * step cost on flat bare ground (routing.ts). */
export const STEP_COST_ORTHOGONAL = 10;
export const STEP_COST_DIAGONAL = 14;

/**
 * Trails wear in where people walk. Each time somebody reaches a tile its
 * wear goes up by one, and every TRAIL_PASS_TICKS the wear fades by
 * TRAIL_FADE. A tile rises to a path level once its wear is at or above that
 * level's WEAR_AT, and falls from it below its WEAR_KEEPS, which is lower so
 * that a tile on the edge does not flicker. With these a way walked there
 * and back twice in a minute shows as a faint track for a minute or so, one
 * walked about three times a minute stays a trail, and one walked eight
 * times a minute is beaten (guesses). One walk, or one there and back,
 * leaves footprints and no track. The fading keeps time with the walking,
 * ten seconds at 1.5 tiles a second, so that a slower walk wears the same
 * trails for the same comings and goings. A trail is slow to go: it stays
 * one down to less wear than a faint track takes to show.
 */
export const TRAIL_PASS_TICKS = Math.round(seconds(10) * (1.5 / WALK_SPEED));
export const TRAIL_FADE = 0.92;
/** Indexed by PathLevel. */
export const WEAR_AT: readonly number[] = [0, 3, 6, 16];
export const WEAR_KEEPS: readonly number[] = [0, 1.5, 2, 10];
