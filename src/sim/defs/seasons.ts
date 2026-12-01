/** Seasons, weather and the yearly crops (hand-off section 9). */
import * as Good from '../ids/goodIdEnum.ts';
import * as Season from '../ids/seasonIdEnum.ts';
import type {SeasonId} from '../ids/types.ts';
import type {GoodAmounts} from './goods.ts';
import {minutes, seconds} from './time.ts';

/** A year is 8 minutes (Erik, 2026-12-01; it was 16): 2 minutes a season. */
export const SEASON_TICKS = minutes(2);
export const SEASONS_PER_YEAR = 4;
export const YEAR_TICKS = SEASON_TICKS * SEASONS_PER_YEAR;

export const SEASON_NAMES: readonly string[] = [
  'Spring',
  'Summer',
  'Autumn',
  'Winter',
];

/** The match opens at the start of spring. */
export function seasonAt(tick: number): SeasonId {
  return (Math.floor(tick / SEASON_TICKS) % SEASONS_PER_YEAR) as SeasonId;
}

/** 1 for the first year. */
export function yearAt(tick: number): number {
  return Math.floor(tick / YEAR_TICKS) + 1;
}

/** 0 at the season's first tick, towards 1 at its last. */
export function seasonProgress(tick: number): number {
  return (tick % SEASON_TICKS) / SEASON_TICKS;
}

export function isWinter(tick: number): boolean {
  return seasonAt(tick) === Season.winter;
}

/** Snow: carriers and construction run at this share of their speed. */
export const WINTER_WORK_SPEED = 0.7;

/**
 * Whether construction, which counts in whole ticks, moves on in this tick:
 * every tick, but in winter only 7 of 10 (WINTER_WORK_SPEED).
 */
export function worksThisTick(tick: number): boolean {
  if (!isWinter(tick)) return true;
  return (
    Math.floor((tick + 1) * WINTER_WORK_SPEED) >
    Math.floor(tick * WINTER_WORK_SPEED)
  );
}

/** A paddy's whole year, reaped at harvest in autumn: this many loads,
 * each of the goods in PADDY_LOAD. */
export const PADDY_LOADS = 12;
export const PADDY_LOAD: Readonly<GoodAmounts> = {
  [Good.rice]: 1,
  [Good.straw]: 1,
};
/** The farmer's work to plant a field, at any time in spring. A field not
 * planted when spring ends waits a year (the time is a guess). */
export const PADDY_PLANT_TICKS = seconds(10);
/** The farmer's work to reap a full field, evenly over its loads, onto a
 * door stack that has no cap (the time is a guess). What is still standing
 * when winter comes is lost (guess). */
export const PADDY_REAP_TICKS = seconds(30);
/** A tea plantation's year, split between the spring and summer picks. */
export const TEA_PER_YEAR = 6;
export const TEA_PICK_SEASONS: readonly SeasonId[] = [
  Season.spring,
  Season.summer,
];
export const TEA_PER_PICK = TEA_PER_YEAR / TEA_PICK_SEASONS.length;
/** The farmer's work to take one pick, evenly over its loads (guess). */
export const TEA_PICK_TICKS = seconds(30);

export const TYPHOONS_PER_SUMMER = {min: 1, max: 2} as const;
export const TYPHOON_WARNING_TICKS = seconds(20);
export const TYPHOON_RADIUS = 15;
/** How long a typhoon rages once it has arrived: the fields are damaged as
 * it arrives, the rest is for the eye (guess). */
export const TYPHOON_STORM_TICKS = seconds(12);
/** Share of this year's crop an unirrigated / irrigated paddy loses. */
export const TYPHOON_LOSS = 0.5;
export const TYPHOON_LOSS_IRRIGATED = 0.15;
/** Chance that a given summer day is a rain day, and how long a day is.
 * Not given: guesses. */
export const RAIN_CHANCE = 0.3;
export const RAIN_DAY_TICKS = seconds(20);
