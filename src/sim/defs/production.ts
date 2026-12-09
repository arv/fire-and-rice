/** Tuning for working buildings (task 1B). Guesses: the hand-off gives only
 * whole cycle times. */
import {seconds} from './time.ts';

/**
 * A gatherer's cycle covers the walk out, the work at the node and the walk
 * home, so that a building keeps the hand-off's rate wherever its trees
 * stand. However far they are, the work itself takes at least this long,
 * unless the recipe's gather says otherwise (the woodcutter's 4 s).
 */
export const MIN_GATHER_WORK_TICKS = seconds(8);

/** The most a quarry's stone or sulfur share can be set to: the share is a
 * whole number, and 0 means never that one. */
export const QUARRY_MIX_MAX = 9;

/** How many of the nearest nodes a gatherer tries to find a way to. */
export const GATHER_TRIES = 6;

/** A gatherer that found nothing looks again this often. */
export const GATHER_RETRY_TICKS = seconds(2);
