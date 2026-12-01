import {describe, expect, it} from 'vitest';
import type {StatsSample} from '../protocol/statsFeed';
import {YEAR_TICKS} from '../sim/defs/seasons';
import {minutes} from '../sim/defs/time';
import * as Good from '../sim/ids/goodIdEnum.ts';
import {
  finalFigures,
  goodsSeen,
  matchTotals,
  niceMax,
  prestigeSeries,
  rateSeries,
  recentRate,
  riceYearSeries,
  armySeries,
} from './statsView';

/** One sample a minute: rice made grows by `perMinute`. */
function match(count: number, perMinute: number): StatsSample[] {
  return Array.from({length: count}, (_, i) => ({
    tick: minutes(i),
    seats: [
      {
        prestige: i,
        full: {
          made: {[Good.rice]: i * perMinute},
          used: {},
          stock: {[Good.log]: 5},
          army: 2,
          lost: 0,
          killed: 0,
          peakPopulation: 0,
        },
      },
      {prestige: 2 * i},
    ],
  }));
}

describe("the statistics window's figures", () => {
  it('turns running totals into rates', () => {
    const samples = match(10, 3);
    expect(rateSeries(samples, 0, 'made', Good.rice)[0]!.value).toBe(3);
    expect(recentRate(samples, 0, 'made', Good.rice)).toBe(3);
    expect(goodsSeen(samples, 0)).toEqual([Good.log, Good.rice]);
  });

  it('counts the rice of the last year only', () => {
    const years = YEAR_TICKS / minutes(1);
    const series = riceYearSeries(match(years * 2 + 1, 1), 0);
    expect(series[3]!.value).toBe(3);
    expect(series.at(-1)!.value).toBe(years);
  });

  it('knows a rival by its prestige alone', () => {
    const samples = match(3, 1);
    expect(armySeries(samples, 1)).toEqual([]);
    expect(riceYearSeries(samples, 1)).toEqual([]);
    expect(prestigeSeries(samples, 1).map(p => p.value)).toEqual([0, 2, 4]);
  });

  it("gives the end screen a seat's last figures, if known", () => {
    expect(finalFigures(match(4, 2), 0)).toEqual({army: 2, riceYear: 6});
    expect(finalFigures(match(4, 2), 1)).toBeNull();
    expect(finalFigures([], 0)).toBeNull();
  });

  it('takes no rate over the sliver before the closing sample', () => {
    const samples = match(4, 6);
    const last = samples.at(-1)!;
    // The decision, a tick after a regular sample, with one more made.
    samples.push({
      tick: last.tick + 1,
      seats: [
        {
          prestige: 0,
          full: {
            made: {[Good.rice]: 19},
            used: {},
            stock: {},
            army: 0,
            lost: 0,
            killed: 0,
            peakPopulation: 0,
          },
        },
      ],
    });
    const series = rateSeries(samples, 0, 'made', Good.rice);
    expect(series).toHaveLength(4);
    expect(series.at(-1)!.tick).toBe(last.tick + 1);
    expect(series.at(-1)!.value).toBeCloseTo((7 * 1200) / 1201);
  });

  it('sums up a whole match', () => {
    const samples = match(4, 2);
    samples[1]!.seats[0]!.full!.army = 9;
    samples[3]!.seats[0]!.full!.made[Good.log] = 4;
    Object.assign(samples[3]!.seats[0]!.full!, {
      peakPopulation: 40,
      killed: 7,
      lost: 3,
    });
    expect(matchTotals(samples, 0)).toEqual({
      goods: 10,
      rice: 6,
      peakArmy: 9,
      peakPopulation: 40,
      killed: 7,
      lost: 3,
    });
    expect(matchTotals(samples, 1)).toBeNull();
    expect(matchTotals([], 0)).toBeNull();
  });

  it('scales its axes', () => {
    expect(niceMax([])).toBe(4);
    expect(niceMax([37])).toBe(40);
    expect(niceMax([101])).toBe(200);
  });
});
