/**
 * The paces the game runs at, and the one a small screen's single button
 * goes on to (TopBar.tsx): from a pause to normal, then twice as fast, then
 * four times, and round.
 */
export const PACES = [1, 2, 4] as const;

export function nextPace(speed: number): number {
  return PACES[
    (PACES.indexOf(speed as (typeof PACES)[number]) + 1) % PACES.length
  ]!;
}
