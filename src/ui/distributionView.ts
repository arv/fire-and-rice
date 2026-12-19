/**
 * The distribution window's figures: which goods several kinds of building
 * compete for, and in what order a seat has them. Who asks for what is read
 * off the tables the carriers go by, so that a new building joins the lists
 * by itself.
 */
import {BUILDING_DEFS} from '../sim/defs/buildings';
import {CONSUMER_IDS, FOOD_GOODS} from '../sim/defs/economy';
import {GOOD_IDS, goodDef, goodEntries} from '../sim/defs/goods';
import {CONSUMER_OF} from '../sim/defs/logistics';
import {UNIT_DEFS} from '../sim/defs/units';
import {UPGRADE_DEFS} from '../sim/defs/upgrades';
import * as C from '../sim/ids/consumerIdEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {ConsumerId, GoodId} from '../sim/ids/types';

export const CONSUMER_NAMES: Readonly<Record<ConsumerId, string>> = {
  [C.construction]: 'Building sites',
  [C.charcoalKiln]: 'Charcoal kilns',
  [C.tatara]: 'Tatara furnaces',
  [C.smithy]: 'Smithies',
  [C.smithyMatchlocks]: 'Smithies (matchlocks)',
  [C.swordsmith]: 'Swordsmiths',
  [C.powderMill]: 'Powder mills',
  [C.upgrade]: 'Upgrades',
  [C.recruitment]: 'New carriers',
  [C.brewery]: 'Sake breweries',
  [C.workerFood]: 'Heavy workers’ food',
  [C.stipends]: 'Stipends',
  [C.stable]: 'Stables',
  [C.military]: 'Soldiers and garrisons',
  [C.market]: 'Markets',
  [C.teaHouse]: 'Tea houses',
  [C.imports]: 'Harbours (to import)',
};

/** The conflicts the hand-off names (section 3), shown first. */
const NAMED: readonly GoodId[] = [
  Good.charcoal,
  Good.pigIron,
  Good.rice,
  Good.log,
  Good.stone,
];

function askersOf(good: GoodId): Set<ConsumerId> {
  const out = new Set<ConsumerId>();
  const has = (pile: object): boolean => good in pile;
  for (const def of BUILDING_DEFS) {
    if (def.buildable && has(def.cost)) out.add(C.construction);
    const consumer = CONSUMER_OF[def.id];
    if (consumer === undefined) continue;
    for (const r of def.recipes) {
      if (!has(r.inputs)) continue;
      // A smithy forging matchlocks stands apart (logisticsMatch.ts).
      out.add(Good.matchlock in r.outputs ? C.smithyMatchlocks : consumer);
    }
  }
  // A harbour asks for the coin it buys saltpetre with (harbour.ts), and a
  // market for what it buys with (market.ts).
  if (good === Good.coin) out.add(C.imports).add(C.market);
  if (UPGRADE_DEFS.some(u => has(u.cost))) out.add(C.upgrade);
  if (FOOD_GOODS.includes(good)) out.add(C.workerFood);
  // Stipends draw rice in store, and keep back what the army will draw until
  // the harvest from whatever ranks below them (logisticsMatch.ts).
  if (good === Good.rice) out.add(C.recruitment).add(C.stipends);
  if (
    good === Good.sake ||
    good === Good.gunpowder ||
    UNIT_DEFS.some(u => goodEntries(u.equipment ?? {}).some(e => e[0] === good))
  ) {
    out.add(C.military);
  }
  return out;
}

export interface Contest {
  good: GoodId;
  /** Who asks for it, in the order a list starts out in. */
  consumers: ConsumerId[];
}

/**
 * The goods two or more kinds of building ask for. A market, which buys
 * nothing and only sells what is over, joins a list but does not make one.
 */
export const CONTESTS: readonly Contest[] = [
  ...NAMED,
  ...GOOD_IDS.filter(g => !NAMED.includes(g)),
].flatMap(good => {
  const askers = askersOf(good);
  if (askers.size < 2) return [];
  if (goodDef(good).marketValue > 0) askers.add(C.market);
  return [{good, consumers: CONSUMER_IDS.filter(c => askers.has(c))}];
});

/** A seat's order of these consumers: those it has ordered first, as in the
 * sim (systems/logisticsPriorities.ts). */
export function orderOf(
  contest: Contest,
  chosen: readonly ConsumerId[] | undefined,
): ConsumerId[] {
  const order = chosen ?? CONSUMER_IDS;
  const rank = (c: ConsumerId): number => {
    const at = order.indexOf(c);
    return at >= 0 ? at : order.length + CONSUMER_IDS.indexOf(c);
  };
  return [...contest.consumers].sort((a, b) => rank(a) - rank(b));
}

/** The whole list to send for a new order of the shown ones: those not
 * shown keep their places after them. */
export function fullOrder(shown: readonly ConsumerId[]): ConsumerId[] {
  return [...shown, ...CONSUMER_IDS.filter(c => !shown.includes(c))];
}

export function isChanged(
  contest: Contest,
  chosen: readonly ConsumerId[] | undefined,
): boolean {
  const now = orderOf(contest, chosen);
  return now.some((c, i) => c !== contest.consumers[i]);
}
