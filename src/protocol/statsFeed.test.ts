import {describe, expect, it} from 'vitest';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {History, HistorySample} from '../sim/systems/history.ts';
import {applyStats, StatsFeed, type StatsSample} from './statsFeed.ts';

function sample(tick: number): HistorySample {
  const seat = (rice: number) => ({
    made: {[Good.rice]: rice},
    used: {},
    stock: {[Good.rice]: rice},
    army: rice,
    lost: 0,
    killed: 0,
    peakPopulation: 0,
    prestige: rice + 1,
  });
  return {tick, seats: [seat(1), seat(2)]};
}

const history = (every: number, ...ticks: number[]): History => ({
  every,
  closed: false,
  samples: ticks.map(sample),
});

describe('the statistics feed', () => {
  it("keeps a rival's goods and army back, but not its prestige", () => {
    const update = new StatsFeed().next(history(10, 0), 0, false)!;
    const [mine, theirs] = update.samples[0]!.seats;
    expect(mine!.full?.army).toBe(1);
    expect(theirs).toEqual({prestige: 3});
    expect(JSON.stringify(theirs)).not.toContain('made');
  });

  it('sends each sample once', () => {
    const feed = new StatsFeed();
    expect(feed.next(history(10, 0), 0, false)!.all).toBe(true);
    expect(feed.next(history(10, 0), 0, false)).toBeUndefined();
    const more = feed.next(history(10, 0, 10, 20), 0, false)!;
    expect(more.all).toBe(false);
    expect(more.samples.map(s => s.tick)).toEqual([10, 20]);
  });

  it('sends all of it again once thinned, or once all may be seen', () => {
    const feed = new StatsFeed();
    let held: readonly StatsSample[] = applyStats(
      [],
      feed.next(history(10, 0, 10, 20), 0, false)!,
    );
    held = applyStats(held, feed.next(history(20, 0, 20, 40), 0, false)!);
    expect(held.map(s => s.tick)).toEqual([0, 20, 40]);
    const revealed = feed.next(history(20, 0, 20, 40), 0, true)!;
    expect(revealed.all).toBe(true);
    expect(revealed.samples[0]!.seats[1]!.full?.army).toBe(2);
  });
});
