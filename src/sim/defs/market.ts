/** Market pricing (hand-off section 7). */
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
/** Harbour import price of one saltpetre, in coin. */
export const SALTPETRE_PRICE = 3;
/** Castle town: coin per minute, and the bonus on the sales of its owner's
 * markets within its radius (sim/policies.ts). */
export const CASTLE_TOWN_COIN_PER_MINUTE = 2;
export const CASTLE_TOWN_SALE_BONUS = 0.25;
