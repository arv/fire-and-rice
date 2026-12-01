/** The statistics window's figures, worked out of the history's samples. */
import type {SeatFigures, StatsSample} from '../protocol/statsFeed';
import {GOOD_IDS, goodEntries} from '../sim/defs/goods';
import {HISTORY_EVERY_TICKS} from '../sim/defs/history';
import {YEAR_TICKS} from '../sim/defs/seasons';
import {minutes} from '../sim/defs/time';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {GoodId, Owner} from '../sim/ids/types';

export interface Point {
  tick: number;
  value: number;
}

type Full = NonNullable<SeatFigures['full']>;

const MINUTE = minutes(1);
/** What "per minute" is averaged over in the list of goods. */
export const RECENT_TICKS = minutes(5);

/** The seat's figures in each sample that has them. */
function known(
  samples: readonly StatsSample[],
  seat: Owner,
): {tick: number; full: Full}[] {
  return samples.flatMap(s => {
    const full = s.seats[seat]?.full;
    return full ? [{tick: s.tick, full}] : [];
  });
}

export function stockSeries(
  samples: readonly StatsSample[],
  seat: Owner,
  good: GoodId,
): Point[] {
  return known(samples, seat).map(s => ({
    tick: s.tick,
    value: s.full.stock[good] ?? 0,
  }));
}

/** How fast a good was made or used, a minute, between each sample and the
 * one before. The sample taken as the match is decided can fall just after
 * another, where one plank would read as hundreds a minute: no rate is taken
 * over less than the gap the samples are kept at. */
export function rateSeries(
  samples: readonly StatsSample[],
  seat: Owner,
  flow: 'made' | 'used',
  good: GoodId,
): Point[] {
  const mine = known(samples, seat);
  let from = 0;
  return mine.slice(1).map((s, i) => {
    while (from < i && mine[from + 1]!.tick <= s.tick - HISTORY_EVERY_TICKS) {
      from++;
    }
    const before = mine[from]!;
    const n = (s.full[flow][good] ?? 0) - (before.full[flow][good] ?? 0);
    return {tick: s.tick, value: (n * MINUTE) / (s.tick - before.tick)};
  });
}

/** The same over the last few minutes, or since the match began. */
export function recentRate(
  samples: readonly StatsSample[],
  seat: Owner,
  flow: 'made' | 'used',
  good: GoodId,
): number {
  const mine = known(samples, seat);
  const last = mine[mine.length - 1];
  if (!last) return 0;
  const first = mine.find(s => s.tick >= last.tick - RECENT_TICKS) ?? mine[0]!;
  const ticks = last.tick - first.tick;
  if (ticks <= 0) return 0;
  const n = (last.full[flow][good] ?? 0) - (first.full[flow][good] ?? 0);
  return (n * MINUTE) / ticks;
}

/** The goods the seat has had, made or used at any time in the history. */
export function goodsSeen(
  samples: readonly StatsSample[],
  seat: Owner,
): GoodId[] {
  const mine = known(samples, seat);
  return GOOD_IDS.filter(good =>
    mine.some(
      s => s.full.stock[good] || s.full.made[good] || s.full.used[good],
    ),
  );
}

/** Rice made in the year up to each sample: since the match began, in its
 * first year. */
export function riceYearSeries(
  samples: readonly StatsSample[],
  seat: Owner,
): Point[] {
  const mine = known(samples, seat);
  let from = -1;
  return mine.map(s => {
    while (mine[from + 1]!.tick <= s.tick - YEAR_TICKS) from++;
    const before = mine[from]?.full.made[Good.rice] ?? 0;
    return {tick: s.tick, value: (s.full.made[Good.rice] ?? 0) - before};
  });
}

export function armySeries(
  samples: readonly StatsSample[],
  seat: Owner,
): Point[] {
  return known(samples, seat).map(s => ({tick: s.tick, value: s.full.army}));
}

export function prestigeSeries(
  samples: readonly StatsSample[],
  seat: Owner,
): Point[] {
  return samples.flatMap(s => {
    const figures = s.seats[seat];
    return figures ? [{tick: s.tick, value: figures.prestige}] : [];
  });
}

/** Where a seat stood in the last sample, if the screen may know it: the
 * end screen's two figures. */
export function finalFigures(
  samples: readonly StatsSample[],
  seat: Owner,
): {army: number; riceYear: number} | null {
  const army = armySeries(samples, seat).at(-1);
  const rice = riceYearSeries(samples, seat).at(-1);
  return army && rice ? {army: army.value, riceYear: rice.value} : null;
}

export interface MatchTotals {
  goods: number;
  rice: number;
  /** The largest any sample caught. */
  peakArmy: number;
  peakPopulation: number;
  killed: number;
  lost: number;
}

/** A seat's whole match in a few figures, as far as the history has them:
 * the end screen's summary. */
export function matchTotals(
  samples: readonly StatsSample[],
  seat: Owner,
): MatchTotals | null {
  const mine = known(samples, seat);
  const last = mine.at(-1)?.full;
  if (!last) return null;
  const {made, peakPopulation, killed, lost} = last;
  return {
    goods: goodEntries(made).reduce((sum, [, n]) => sum + n, 0),
    rice: made[Good.rice] ?? 0,
    peakArmy: Math.max(...mine.map(s => s.full.army)),
    peakPopulation,
    killed,
    lost,
  };
}

/** A round number at or above the largest value, never under 4. */
export function niceMax(values: readonly number[]): number {
  const top = Math.max(4, ...values);
  const unit = 10 ** Math.floor(Math.log10(top));
  const step = [1, 2, 4, 5, 8, 10].find(s => s * unit >= top)!;
  return step * unit;
}

/** One figure, with a decimal only where it says something. */
export function short(value: number): string {
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return String(rounded);
}
