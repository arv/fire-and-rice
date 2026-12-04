/** What the stall tests share: the limits and a watched stretch of play. */
import {StallWatch, type StallLimits} from '../debug/stalls.ts';
import {minutes} from '../defs/time.ts';
import type {AiMatch} from './match.ts';

const SAMPLE = 100;

/**
 * How long a match is played: VITE_AI_LONG=1 plays an hour. (The test files
 * read the variable, which only a file vite's types reach can do.)
 */
export const playTicks = (long: boolean): number => minutes(long ? 60 : 20);
/** Seats and the map each is given (defs/mapGen.ts). */
export const SIZES: readonly {seats: number; size: number}[] = [
  {seats: 2, size: 80},
  {seats: 3, size: 92},
  {seats: 4, size: 100},
];
export const SEEDS = [1, 7, 42];

export const LIMITS: StallLimits = {
  idle: minutes(3),
  building: minutes(6),
  carriers: minutes(4),
  pile: 12,
};

/** Play on; returns every stall seen (each kind once per seat and detail). */
export function playWatched(
  match: AiMatch,
  ticks: number,
  watch: StallWatch,
): string[] {
  const found = new Map<string, string>();
  for (let t = 0; t < ticks; t++) {
    match.step();
    if (match.world.tick % SAMPLE !== 0) continue;
    watch.sample(match.world);
    if (match.world.tick % (SAMPLE * 6) !== 0) continue;
    for (const s of watch.stalls(match.world)) {
      const key = `${s.seat} ${s.kind} ${s.detail}`;
      if (!found.has(key)) {
        found.set(
          key,
          `[${(match.world.tick / 1200).toFixed(1)} min] seat ${s.seat} ${s.kind}: ${s.detail} for ${(s.ticks / 1200).toFixed(1)} min`,
        );
      }
    }
  }
  return [...found.values()];
}
