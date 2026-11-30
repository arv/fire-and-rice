/** The sim's clock. Every duration in defs/ is stored in ticks, written
 * with these helpers so the tables read in the hand-off's own units. */
export const TICKS_PER_SECOND = 20;
export const TICK_MS = 1000 / TICKS_PER_SECOND;

export function seconds(n: number): number {
  return Math.round(n * TICKS_PER_SECOND);
}

export function minutes(n: number): number {
  return seconds(n * 60);
}
