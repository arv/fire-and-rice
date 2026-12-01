/**
 * The statistics history on its way to a screen (sim/systems/history.ts
 * keeps it). Samples are sent once each, and what of them a seat may know
 * is decided here, for the server and the solo sim alike:
 *
 * - its own goods, stores and army, and everyone's prestige, which is
 *   public (hand-off section 11);
 * - nothing else of a rival's: its economy and its numbers are what
 *   scouting is for (server/src/sync.ts hides the same);
 * - once a seat sees everything (the match is decided, or it is out of
 *   it), all of it.
 */
import type {GoodAmounts} from '../sim/defs/goods.ts';
import type {Owner} from '../sim/ids/types.ts';
import type {History, HistorySample} from '../sim/systems/history.ts';

export interface SeatFigures {
  prestige: number;
  /** Absent for a rival whose figures are not the viewer's to know. */
  full?: {
    /** Made and used since the match began. */
    made: GoodAmounts;
    used: GoodAmounts;
    stock: GoodAmounts;
    /** In fresh ashigaru. */
    army: number;
    /** Soldiers lost in battle and others' brought down, since the match
     * began. */
    lost: number;
    killed: number;
    /** The most people at once, up to the sample. */
    peakPopulation: number;
  };
}

export interface StatsSample {
  tick: number;
  /** By seat id. */
  seats: SeatFigures[];
}

export interface StatsUpdate {
  /** These are all there are: drop what you held. */
  all: boolean;
  samples: StatsSample[];
}

function figures(
  sample: HistorySample,
  viewer: Owner,
  seesAll: boolean,
): StatsSample {
  return {
    tick: sample.tick,
    seats: sample.seats.map(({prestige, ...full}, seat) =>
      seat === viewer || seesAll ? {prestige, full} : {prestige},
    ),
  };
}

/** What one screen has been sent. A new one has been sent nothing. */
export class StatsFeed {
  #every = 0;
  #tick = -1;
  #seesAll = false;

  /** What the screen has yet to hear, or undefined. */
  next(
    history: History,
    viewer: Owner,
    seesAll: boolean,
  ): StatsUpdate | undefined {
    const {samples, every} = history;
    // A thinned history, or one that now shows more, is sent over.
    const all = every !== this.#every || seesAll !== this.#seesAll;
    let from = samples.length;
    while (from > 0 && (all || samples[from - 1]!.tick > this.#tick)) from--;
    const news = samples.slice(from);
    const last = news[news.length - 1];
    if (!last) return undefined;
    this.#every = every;
    this.#seesAll = seesAll;
    this.#tick = last.tick;
    return {all, samples: news.map(s => figures(s, viewer, seesAll))};
  }
}

export function applyStats(
  held: readonly StatsSample[],
  update: StatsUpdate,
): readonly StatsSample[] {
  return update.all ? update.samples : [...held, ...update.samples];
}
