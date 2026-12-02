/** Market pricing (hand-off section 7). */
import * as Good from '../ids/goodIdEnum.ts';
import type {GoodId} from '../ids/types.ts';
import {minutes, seconds} from './time.ts';

export const SALE_TICKS = seconds(30);
/** A market asks for this many of each good it sells, to have on hand; the
 * building's inputCap limits them all together (guess). */
export const MARKET_STOCK_PER_GOOD = 2;
/** Each sale of a good lowers its price by this share... */
export const PRICE_DROP_PER_SALE = 0.02;
/** ...and the price recovers by this share every interval. */
export const PRICE_RECOVERY = 0.01;
export const PRICE_RECOVERY_TICKS = minutes(1);
/** What a market can buy for coin: the basic goods and the tools. Weapons,
 * armour, iron, steel, gunpowder, horses and sake are left to the crafts. */
export const BUYABLE_GOODS: readonly GoodId[] = [
  Good.log,
  Good.stone,
  Good.charcoal,
  Good.rice,
  Good.fish,
  Good.axe,
  Good.shovel,
  Good.pick,
  Good.sickle,
  Good.net,
  Good.hammer,
];
/** A purchase costs this many times a good's market value. It must stay
 * above the most a sale can fetch (free markets and a castle town:
 * 1.5 x 1.25 = 1.875), or buying to sell again would earn coin. */
export const BUY_PRICE_FACTOR = 2;
/** Each purchase of a good raises its price by this share, which comes back
 * as the fall in sale prices does (guess). */
export const PRICE_RISE_PER_PURCHASE = 0.03;
/** One good bought takes as long as one sold. */
export const PURCHASE_TICKS = SALE_TICKS;
/** The most of one good a market can be told to keep in store. */
export const MAX_BUY_TARGET = 50;
/** Carriers bring a market the coin for this many purchases ahead... */
export const MARKET_PURCHASES_AHEAD = 2;
/** ...and never more than this (guess). */
export const MARKET_COIN_ON_HAND = 12;
/** Harbour import price of one saltpetre, in coin. */
export const SALTPETRE_PRICE = 3;
/** One saltpetre bought and landed takes this long (guess). */
export const IMPORT_TICKS = seconds(30);
/** Harbours buy until a seat has this much saltpetre, anywhere, for each
 * powder mill at work (guess). */
export const SALTPETRE_PER_POWDER_MILL = 4;
/** The coin a harbour asks carriers to have by, at most (guess). */
export const HARBOUR_COIN_ON_HAND = 6;
/** Castle town: coin per minute, and the bonus on the sales of its owner's
 * markets within its radius (sim/policies.ts). */
export const CASTLE_TOWN_COIN_PER_MINUTE = 2;
export const CASTLE_TOWN_SALE_BONUS = 0.25;
