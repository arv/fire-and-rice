/** Winning (hand-off section 11). */
import {minutes} from './time.ts';

export const PRESTIGE_PER_CEREMONY = 5;
export const PRESTIGE_PER_RANK4_SAMURAI = 20;
/** The rank that earns it. */
export const PRESTIGE_SAMURAI_RANK = 4;
export const PRESTIGE_PER_CASTLE_MINUTE = 1;
/** Erik, 2026-12-09: "use prestige 200 to start with". The 300 of 2026-12-01
 * was out of reach: seats ended 30-minute matches at 12 to 19. */
export const PRESTIGE_GOAL = 200;
export const PRESTIGE_COUNTDOWN_TICKS = minutes(5);

/** The time limits a new match may be given, in minutes (the match setting
 * WorldConfig.deadlineMinutes). The match is 30 to 60 minutes long
 * (docs/rebuild/plan.md). */
export const DEADLINE_CHOICES: readonly number[] = [30, 45, 60];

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
/** A vassal has stopped fighting but may defend itself (Erik, 2026-12-01):
 * its soldiers strike a foe's soldiers within this many tiles of its
 * buildings' walls, and nobody further off (systems/peace.ts). The distance
 * is a guess: that of a siege. */
export const VASSAL_DEFENCE_RADIUS = 10;
