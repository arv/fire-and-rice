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
/** What a soldier counts for in an army's strength, by unit key, before its
 * rank (RANK_BONUS) raises it. Guesses, but for the samurai: three ashigaru
 * trade about evenly with one (combat, Erik 2026-11-30). */
export const SUBMISSION_SOLDIER_WEIGHT: Readonly<Record<string, number>> = {
  ashigaru: 1,
  musketeer: 2,
  samurai: 3,
};
export const VASSAL_RICE_TRIBUTE = 0.2;
