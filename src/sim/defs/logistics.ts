/**
 * Tuning for hauling and building (task 1B). The hand-off gives none of
 * these numbers: all are guesses, to be tuned at the milestone playtest.
 */
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as C from '../ids/consumerIdEnum.ts';
import type {BuildingTypeId, ConsumerId} from '../ids/types.ts';
import {seconds} from './time.ts';

/** Work is handed to free carriers this often; seats take turns. */
export const MATCH_INTERVAL = 5;

/** A good nobody asks for waits at its door until the stack is this high,
 * or it has stood this long, then goes to a store. Food goes at once. */
export const CLEAR_STACK_AT = 4;
export const CLEAR_AFTER_TICKS = seconds(30);

/** A good lying at a door is taken before one in store, unless it is this
 * much farther (in travel cost: 10 is one flat tile). */
export const STORE_SOURCE_BIAS = 80;

/** A carrier idle this long walks to stand by the nearest store, within
 * this many tiles of its door, where a player can see the spare hands. */
export const IDLE_GATHER_TICKS = seconds(8);
export const GATHER_RADIUS = 5;

/** Taking up a trade never leaves a seat with fewer carriers than this. */
export const MIN_CARRIERS = 2;
/** A builder with no site keeps the hammer this long before returning it. */
export const BUILDER_LINGER_TICKS = seconds(20);
/** Each stable keeps this many pack horses at work; later horses are goods,
 * for samurai (docs/rebuild/plan.md). */
export const PACK_HORSES_PER_STABLE = 2;
/** A pack horse goes nowhere alone: a carrier leads it, on foot (Erik,
 * 2026-12-04). What it is for is the load, not the pace. The figures below
 * are guesses. A horse standing with nobody at its head is only fetched for
 * a trip of at least this many goods: for fewer, a carrier goes himself. */
export const PACK_WORTH_LEADING = 3;
/** One trip calls at no more doors than this, pick-ups and drops together. */
export const PACK_STOPS = 4;
/** Lashing one good on, or taking one off. */
export const PACK_HANDLING_TICKS = seconds(1);
/** The leader's pace with the horse on the rope, against a person's empty
 * pace: a walk, a little brisker than under a load (LOADED_SPEED), as the
 * leader carries nothing. */
export const LED_SPEED = 0.9;
/** How far ahead of the horse's middle its leader walks, in tiles: half a
 * metre (a tile is 4 m), which is at its shoulder. He is drawn beside it,
 * not before it (render/people.ts). */
export const LEAD_ROPE = 0.125;
/** A led horse with nothing to fetch for this long is taken home to its
 * stable and left there, and its leader is a carrier again. */
export const PACK_IDLE_TICKS = seconds(8);
/** Food at a door this long before it spoils is fetched ahead of ordinary
 * restocking (guess). */
export const RESCUE_FOOD_TICKS = seconds(60);

/** A footprint tile this close to the footprint's mean height is level;
 * levelling one that is not takes this long. */
export const LEVEL_WITHIN = 0.02;
export const FLATTEN_TICKS_PER_TILE = seconds(4);
/** Once a footprint is level, the hill around it is eased toward it, so it
 * ramps into the site instead of standing round it as a wall: the first ring
 * of tiles moves this share of the way to the footprint's height, the next
 * ring the next share, and none moves more than EASE_MOST. */
export const EASE_SHARES = [0.7, 0.35] as const;
export const EASE_MOST = 1.2;
/** A tile within this of the footprint's height is left as it is: only a
 * steep hill needs easing, and gentle ground is not touched. */
export const EASE_FROM = 0.3;

/** What a crossing by boat costs on top of the sailing itself, for the
 * waiting and the handling, as walking cost (10 is one flat tile): goods go
 * by sea only when that saves more than this (guess). */
export const HARBOUR_HANDLING_COST = 150;
/** A boat with room to spare waits no longer than this for goods still on
 * their way to its quay (guess). */
export const BOAT_WAIT_TICKS = seconds(20);

/** Which distribution priority a building's inputs compete as. A site
 * competes as construction. */
export const CONSUMER_OF: Partial<Record<BuildingTypeId, ConsumerId>> = {
  [B.charcoalKiln]: C.charcoalKiln,
  [B.tatara]: C.tatara,
  [B.smithy]: C.smithy,
  [B.swordsmith]: C.swordsmith,
  [B.powderMill]: C.powderMill,
  [B.sakeBrewery]: C.brewery,
  [B.stable]: C.stable,
  [B.market]: C.market,
  [B.teaHouse]: C.teaHouse,
  [B.harbour]: C.imports,
};
