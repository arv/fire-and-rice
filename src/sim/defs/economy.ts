/** Population, workers, building and storage (hand-off sections 2 to 4). */
import * as C from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {ConsumerId, GoodId, UnitTypeId} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {goodEntries, type GoodAmounts} from './goods.ts';
import {minutes, seconds} from './time.ts';

/** The share of the materials in a building that demolishing it gives back,
 * rounded down for each material. */
export const DEMOLISH_REFUND = 0.5;

/** What demolishing gives back of the materials that went into a building. */
export function refundOf(spent: Readonly<GoodAmounts>): GoodAmounts {
  const back: GoodAmounts = {};
  for (const [good, n] of goodEntries(spent)) {
    const share = Math.floor(n * DEMOLISH_REFUND);
    if (share > 0) back[good] = share;
  }
  return back;
}

/** Build time per unit of material, counted from the last delivery. */
export const BUILD_TICKS_PER_MATERIAL = seconds(5);

export const RECRUIT_TICKS = seconds(15);
export const RECRUIT_RICE = 1;
/** Cap before forts, castles and castle towns add theirs (BuildingDef). */
export const BASE_POPULATION_CAP = 30;
/** Rice the headquarters or a castle likes to have by for its recruits
 * (guess). */
export const RECRUIT_RICE_ON_HAND = 3;

/** A heavy worker eats one food per this many production cycles. */
export const HEAVY_CYCLES_PER_FOOD = 2;
/** What a heavy worker will eat. */
export const FOOD_GOODS: readonly GoodId[] = [Good.rice, Good.fish];
/** Food a heavy workplace likes to have by (guess). */
export const HEAVY_FOOD_ON_HAND = 2;

/** Food waiting outside a storehouse longer than this spoils. */
export const SPOIL_TICKS = minutes(2);
/** Food that spoils within this of the last news of it is told in one
 * piece when the time is up. */
export const SPOIL_NEWS_GAP_TICKS = seconds(60);

/** A building idle this long raises an alert. */
export const IDLE_ALERT_TICKS = seconds(60);
/** The window the building panel reports productivity over. */
export const PRODUCTIVITY_WINDOW_TICKS = minutes(5);

/** The HQ's opening stock (section 12, with the tools of section 4). */
export const START_STOCK: Readonly<GoodAmounts> = {
  [Good.log]: 30,
  [Good.stone]: 20,
  [Good.rice]: 25,
  [Good.fish]: 10,
  [Good.axe]: 3,
  [Good.shovel]: 2,
  [Good.pick]: 2,
  [Good.sickle]: 3,
  [Good.net]: 2,
  [Good.hammer]: 3,
  [Good.spear]: 3,
};
export const START_SETTLERS = 20;
export const START_ASHIGARU = 0;

/** Every consumer, in the order a distribution list starts out in (guess). */
export const CONSUMER_IDS: readonly ConsumerId[] = [
  C.construction,
  C.upgrade,
  C.workerFood,
  C.stipends,
  C.recruitment,
  C.charcoalKiln,
  C.tatara,
  C.smithy,
  C.smithyMatchlocks,
  C.swordsmith,
  C.powderMill,
  C.brewery,
  C.stable,
  C.military,
  C.market,
  C.teaHouse,
  C.imports,
];

/** Soldier orders a recruiting building holds at once (guess). */
export const MAX_TRAINING_QUEUE = 8;
/** "Keep garrisons full" arms only these, the first there is gear for. A
 * samurai costs rice for as long as he lives, so he is always ordered. */
export const AUTO_ARM_UNITS: readonly UnitTypeId[] = [U.ashigaru, U.musketeer];
/** "Keep garrisons full" leaves at least this many carriers (guess). An
 * order the player gives leaves only MIN_CARRIERS. */
export const AUTO_ARM_SPARE_CARRIERS = 6;
/** Spears a castle with "keep garrisons full" has brought ahead (guess). */
export const AUTO_ARM_GEAR_ON_HAND = 2;
/** Sake a garrison asks for at a time, while someone in it can rise. */
export const GARRISON_SAKE_ON_HAND = 1;

/** One line of the smithies' list: keep this many of a good in store. */
export interface SmithyTarget {
  good: GoodId;
  keep: number;
}
export const MAX_SMITHY_KEEP = 20;
/** What a seat's smithies start out keeping, most wanted first. A tool a
 * post waits for is forged ahead of all of it, so no tool needs a target. */
export const SMITHY_DEFAULTS: readonly Readonly<SmithyTarget>[] = [
  {good: Good.spear, keep: 3},
  {good: Good.armour, keep: 0},
  {good: Good.matchlock, keep: 0},
  {good: Good.axe, keep: 0},
  {good: Good.shovel, keep: 0},
  {good: Good.pick, keep: 0},
  {good: Good.sickle, keep: 0},
  {good: Good.net, keep: 0},
  {good: Good.hammer, keep: 0},
];
