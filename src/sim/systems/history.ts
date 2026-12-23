/**
 * The match's history, for the statistics screen: each seat's goods, army
 * and prestige, sampled now and then. It is world state, so it is saved
 * with the match and the server holds it for every seat (protocol/
 * statsFeed.ts says who may see what). Nothing in the game reads it back.
 *
 * What was made and used is kept as running totals (tallies.ts), so that
 * thinning a long history is only dropping every other sample: the difference between two
 * that are left is still right. So are the soldiers lost and killed. The
 * most people a seat has had is looked at every tick, and each sample holds
 * the most up to then.
 */
import {addGoods, goodEntries, type GoodAmounts} from '../defs/goods.ts';
import {HISTORY_EVERY_TICKS, MAX_HISTORY_SAMPLES} from '../defs/history.ts';
import {unitDef} from '../defs/units.ts';
import * as Match from '../ids/matchStateEnum.ts';
import type {GoodId} from '../ids/types.ts';
import {bool, counts, int, list, num, record, type Infer} from '../schema.ts';
import {strengthOf} from '../strength.ts';
import {isDead, type World} from '../world.ts';
import {countPeople} from './population.ts';
import {defineSlice, getSlice, type System} from './system.ts';
import {flowOf, flowSlice, tallyOf, tallySlice} from './tallies.ts';

const SEAT_SAMPLE = record({
  /** Made and used since the match began. */
  made: counts<GoodId>(),
  used: counts<GoodId>(),
  /** In the seat's stores then. */
  stock: counts<GoodId>(),
  /** Every soldier it had, in fresh ashigaru (sim/strength.ts). */
  army: num(),
  prestige: int(),
  /** As tallies.ts keeps them, up to then. */
  lost: int(0),
  killed: int(0),
  peakPopulation: int(0),
});

const SAMPLE = record({
  tick: int(0),
  /** By seat id. */
  seats: list(SEAT_SAMPLE),
});
export type HistorySample = Infer<typeof SAMPLE>;
export type SeatSample = Infer<typeof SEAT_SAMPLE>;

const HISTORY = record({
  /** Ticks between the samples kept: it doubles when the list is full. */
  every: int(1),
  samples: list(SAMPLE),
  /** The match was decided and the last sample taken. */
  closed: bool(),
});
export type History = Infer<typeof HISTORY>;

export const historySlice = defineSlice('history', HISTORY, (): History => ({
  every: HISTORY_EVERY_TICKS,
  samples: [],
  closed: false,
}));

function sample(world: World): HistorySample {
  const stocks: GoodAmounts[] = world.players.map(() => ({}));
  for (const b of world.buildings.values()) {
    const stock = stocks[b.owner];
    if (b.dead || !stock) continue;
    for (const [good, n] of goodEntries(b.stock)) addGoods(stock, good, n);
  }
  const armies = world.players.map(() => 0);
  for (const u of world.units.values()) {
    if (!isDead(u) && unitDef(u.kind).soldier && u.owner in armies) {
      armies[u.owner]! += strengthOf(u);
    }
  }
  return {
    tick: world.tick,
    seats: world.players.map(p => {
      const flow = flowOf(world, p.id);
      return {
        made: {...flow.made},
        used: {...flow.used},
        stock: p.alive ? stocks[p.id]! : {},
        army: Math.round(armies[p.id]! * 10) / 10,
        prestige: Math.floor(p.prestige),
        ...tallyOf(world, p.id),
      };
    }),
  };
}

function tickHistory(world: World): void {
  const history = getSlice(world, historySlice);
  if (history.closed) return;
  countPeople(world).forEach((people, owner) => {
    const tally = tallyOf(world, owner);
    if (people > tally.peakPopulation) tally.peakPopulation = people;
  });
  const due = world.tick % history.every === 0;
  // The decision is sampled as it falls, for the end screen: the world
  // stops ticking there.
  if (world.outcome.state === Match.over) {
    history.closed = true;
    history.samples.push(sample(world));
    return;
  }
  if (!due) return;
  history.samples.push(sample(world));
  if (history.samples.length <= MAX_HISTORY_SAMPLES) return;
  history.every *= 2;
  history.samples = history.samples.filter(s => s.tick % history.every === 0);
}

export function historyOf(world: World): History {
  return getSlice(world, historySlice);
}

export function historySystem(): System {
  return {
    name: 'history',
    slices: [historySlice, flowSlice, tallySlice],
    tick: tickHistory,
  };
}
