/** Population, workers, building and storage (hand-off sections 2 to 4). */
import * as C from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {ConsumerId, GoodId} from '../ids/types.ts';
import type {GoodAmounts} from './goods.ts';
import {minutes, seconds} from './time.ts';

/** Build time per unit of material, counted from the last delivery. */
export const BUILD_TICKS_PER_MATERIAL = seconds(5);

export const RECRUIT_TICKS = seconds(30);
export const RECRUIT_RICE = 1;
/** Cap before forts, castles and castle towns add theirs (BuildingDef). */
export const BASE_POPULATION_CAP = 30;
/** Rice a castle likes to have by for its recruits (guess). */
export const CASTLE_RICE_ON_HAND = 3;

/** A heavy worker eats one food per this many production cycles. */
export const HEAVY_CYCLES_PER_FOOD = 2;
/** What a heavy worker will eat. */
export const FOOD_GOODS: readonly GoodId[] = [Good.rice, Good.fish];
/** Food a heavy workplace likes to have by (guess). */
export const HEAVY_FOOD_ON_HAND = 2;

/** Food waiting outside a storehouse longer than this spoils. */
export const SPOIL_TICKS = minutes(2);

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
export const START_ASHIGARU = 5;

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
  C.market,
  C.teaHouse,
];
