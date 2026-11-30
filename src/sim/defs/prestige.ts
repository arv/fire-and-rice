/** Winning (hand-off section 11). */
import {minutes} from './time.ts';

export const PRESTIGE_PER_CEREMONY = 5;
export const PRESTIGE_PER_RANK4_SAMURAI = 20;
export const PRESTIGE_PER_CASTLE_MINUTE = 1;
export const PRESTIGE_GOAL = 1000;
export const PRESTIGE_COUNTDOWN_TICKS = minutes(5);

/** An AI offers submission when its army and yearly rice are both under
 * this share of yours for this many seasons running. */
export const SUBMISSION_RATIO = 1 / 3;
export const SUBMISSION_SEASONS = 2;
export const VASSAL_RICE_TRIBUTE = 0.2;
