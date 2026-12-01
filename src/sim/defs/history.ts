/** How much of a match the statistics screen keeps (both numbers are
 * choices, not from the hand-off). */
import {seconds} from './time.ts';

export const HISTORY_EVERY_TICKS = seconds(30);
/** At this many, every other sample goes and the gap between them doubles:
 * 80 minutes at 30 s, then 160 at a minute. */
export const MAX_HISTORY_SAMPLES = 160;
