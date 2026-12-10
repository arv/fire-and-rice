/** The two permanent choices, offered at tier II (hand-off section 8). */
import * as B from '../ids/buildingTypeIdEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import {minutes} from './time.ts';

/** Guilds: no price drop; crafted goods sell for more. */
export const GUILD_CRAFTED_BONUS = 0.3;
/** Free markets: all prices up and saltpetre cheaper, but temples and
 * shrines resent it: their speed bonus is multiplied by this. */
export const FREE_MARKET_PRICE_BONUS = 0.5;
export const FREE_MARKET_SALTPETRE_DISCOUNT = 0.3;
export const FREE_MARKET_AURA_FACTOR = 0.5;

/** Warrior-farmers: paddy bonus per garrisoned ashigaru, and its cap. */
export const FARMER_PADDY_BONUS = 0.05;
export const FARMER_PADDY_BONUS_CAP = 0.25;
/** Share of each building's ashigaru who leave for the autumn harvest. */
export const FARMER_AUTUMN_LEAVE = 0.5;
export const FARMER_SAMURAI_CAP = 6;

/** How far each military building's garrison reaches to the paddies it
 * raises. The hand-off's "that building's radius" was its territory, which is
 * gone, so these keep those numbers. */
export const FARMER_PADDY_REACH: Partial<Record<BuildingTypeId, number>> = {
  [B.watchtower]: 6,
  [B.fort]: 9,
  [B.castle]: 12,
};

/** Rice stipends are counted in shares of a rice, this many to one, so that
 * the count stays whole whatever the rates in defs/units.ts. */
export const STIPEND_SHARES = minutes(4);

/** Stipends that fall into arrears again within this of the last news of
 * it are told only when the time is up. */
export const STIPEND_NEWS_GAP_TICKS = minutes(2);

/** An army whose stipends are owed deals this share less damage. */
export const UNPAID_DAMAGE_PENALTY = 0.25;
