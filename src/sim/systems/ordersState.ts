/**
 * What a unit under orders keeps beside its record: the route queued behind
 * the order it is walking, where an attack-move is headed, and its own
 * fighting clock. Walking (movement.ts), orders (orders.ts) and fighting
 * (combat.ts) share it.
 */
import {NO_ID} from '../ids/types.ts';
import type {EntityId} from '../ids/types.ts';
import {
  added,
  bool,
  dict,
  int,
  list,
  num,
  oneOf,
  record,
  type Infer,
} from '../schema.ts';
import type {Unit, World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

/** How a leg is walked: past everything, fighting what it meets, or past
 * everything for the first half of the way and fighting for the rest. */
export const LEG_MOVE = 0;
export const LEG_ATTACK = 1;
export const LEG_HALF = 2;
export type LegMode = typeof LEG_MOVE | typeof LEG_ATTACK | typeof LEG_HALF;

/** Legs one unit may hold behind the order it is walking. Generous: it is a
 * ceiling on memory against a hostile client, not on play. */
export const WAYPOINT_QUEUE_CAP = 32;

const legMode = oneOf<LegMode>([LEG_MOVE, LEG_ATTACK, LEG_HALF]);

export const WAYPOINT = record({
  x: int(0),
  y: int(0),
  mode: legMode,
  /** The squad's pace for this leg, as a def speed; 0 = its own. */
  pace: num(),
  /** One leg of a patrol: it goes to the back of the route when taken. */
  patrol: bool(),
  /** Where a patrol began. New spots are walked before it. */
  home: bool(),
});
export type Waypoint = Infer<typeof WAYPOINT>;

export const ORDER_STATE = record({
  /** Legs to walk after this order, first first. */
  queue: list(WAYPOINT, WAYPOINT_QUEUE_CAP),
  /** Where an attack-move is headed. A fight eats the path, so the way
   * there is planned again from this. */
  destX: int(0),
  destY: int(0),
  /** A half attack-move walks past everything until its path cursor gets
   * here; 0 = it fights already. */
  engageIdx: int(0),
  /** The pace of the squad it is marching with, as a def speed; 0 = its
   * own. */
  pace: num(),
  /** The building it was ordered to attack, or -1. */
  assaultId: int(),
  /** The building it is walking to go inside, or -1. */
  enterId: int(),
  /** The rival building it is walking to take rice from, or -1... */
  raidId: added(int(), NO_ID),
  /** ...and its own store it is bringing what it carries to, or -1
   * (plunder.ts). */
  stashId: added(int(), NO_ID),
  /** The tile it is to volley at once it is in range, or -1. */
  volleyX: int(),
  volleyY: int(),
  /** Ticks of its charge left; 0 = not charging. */
  chargeLeft: int(0),
  /** The charge's heavier first blow has been struck. */
  chargeSpent: bool(),
  /** The charger its spear wall has already met this charge, or -1. */
  counteredId: int(),
  /** Ticks in a row a standing enemy has held its walk off
   * (separation.ts). */
  heldTicks: int(0),
  /** Ticks until it can strike again. */
  cooldown: int(0),
  /** No search for a way to a walled-off target before this tick. */
  repathAt: int(0),
});
export type OrderState = Infer<typeof ORDER_STATE>;

export const ordersSlice = defineSlice(
  'unitOrders',
  dict(ORDER_STATE),
  () => new Map<EntityId, OrderState>(),
);

/** The unit's order state, if it has any. */
export function peekOrders(world: World, unit: Unit): OrderState | undefined {
  return getSlice(world, ordersSlice).get(unit.id);
}

/** The unit's order state, made on first use. */
export function orderState(world: World, unit: Unit): OrderState {
  const slice = getSlice(world, ordersSlice);
  let state = slice.get(unit.id);
  if (!state) {
    state = {
      queue: [],
      destX: 0,
      destY: 0,
      engageIdx: 0,
      pace: 0,
      assaultId: NO_ID,
      enterId: NO_ID,
      raidId: NO_ID,
      stashId: NO_ID,
      volleyX: NO_ID,
      volleyY: NO_ID,
      chargeLeft: 0,
      chargeSpent: false,
      counteredId: NO_ID,
      heldTicks: 0,
      cooldown: 0,
      repathAt: 0,
    };
    slice.set(unit.id, state);
  }
  return state;
}

/** A new order takes back what the unit meant to do on arrival: going
 * inside, taking rice up or setting it down, or loosing a volley. */
export function forgetIntent(state: OrderState): void {
  state.enterId = NO_ID;
  state.raidId = NO_ID;
  state.stashId = NO_ID;
  state.volleyX = NO_ID;
  state.volleyY = NO_ID;
}
