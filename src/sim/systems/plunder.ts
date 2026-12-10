/**
 * Raids for rice. Soldiers sent at a rival's building (the `plunder` order,
 * orders.ts) walk to its door and take up the rice there: what is stacked
 * outside a paddy, or what a store holds, less what a carrier of the owner's
 * is already coming for. Each takes as many bags as a
 * person carries (RAID_CARRY), and the bags leave the pile for its hands:
 * nothing is made or lost, so the ledger has nothing to write down. A
 * soldier with rice in its hands and no order brings it to the nearest of
 * its seat's stores that takes it, and sets it down there. Killed on the
 * way, it drops what it carries where it falls (damage.ts).
 *
 * The rice goes on its back, so it walks at a loaded pace, and under a plain
 * move it fights nobody: a raider is caught by running after it.
 */
import {RAID_CARRY, WALL_REACH} from '../defs/combat.ts';
import {addGoods, NO_GOOD} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as Good from '../ids/goodIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {
  findBuilding,
  isDead,
  isLaden,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {wallDistance} from './combatRules.ts';
import {alert} from './damage.ts';
import {bookings, supplyPile, unreserved} from './logisticsJobs.ts';
import {accepts, doorIdx, nearestStore, storesOf} from './logisticsPlaces.ts';
import {isWalking, stopWalking, tileOf, walkRoute} from './movement.ts';
import {
  forgetIntent,
  orderState,
  peekOrders,
  type OrderState,
} from './ordersState.ts';
import {mayAssault} from './peace.ts';
import type {System} from './system.ts';

/** The good raids are for. */
export const RAID_GOOD = Good.rice;

/** Set a soldier walking to a building's door under a plain move, meaning
 * to do something there. False if it cannot get there. */
function walkToDoor(world: World, unit: Unit, b: Building): boolean {
  if (!walkRoute(world, unit, doorIdx(world, b))) return false;
  unit.order = Order.move;
  unit.targetId = NO_ID;
  if (unit.action === Action.fight) unit.action = Action.idle;
  return true;
}

/** Send a soldier at a rival's building for its rice, in place of what it
 * was doing and meant to do after. False if it cannot get there, and then
 * nothing changes. The caller has checked the order. */
export function sendToPlunder(world: World, unit: Unit, b: Building): boolean {
  if (!walkToDoor(world, unit, b)) return false;
  const state = orderState(world, unit);
  state.queue.length = 0;
  forgetIntent(state);
  state.assaultId = NO_ID;
  state.engageIdx = 0;
  state.pace = 0;
  state.raidId = b.id;
  return true;
}

/** The order is done, or cannot be: the soldier stands where it is. */
function stand(world: World, unit: Unit, state: OrderState): void {
  state.raidId = NO_ID;
  state.stashId = NO_ID;
  stopWalking(unit);
  if (unit.order === Order.move) unit.order = Order.none;
}

/** Whether the unit is at the building's walls; if it is not and has
 * stopped short, it is set walking again. False also when it cannot get
 * there, and then it stands. */
function reached(
  world: World,
  unit: Unit,
  state: OrderState,
  b: Building,
): boolean {
  if (wallDistance(unit, footprintOf(b)) <= WALL_REACH) return true;
  if (!isWalking(unit) && !walkToDoor(world, unit, b))
    stand(world, unit, state);
  return false;
}

/** Take up what rice there is, as much as one person carries. */
function takeRice(world: World, unit: Unit, state: OrderState, b: Building) {
  stand(world, unit, state);
  const held = unit.carryGood === RAID_GOOD ? unit.carryCount : 0;
  if (unit.carryGood !== NO_GOOD && held === 0) return;
  // What a carrier of the owner's is already coming for is left for it, as
  // spoilage leaves it (spoilage.ts).
  const n = Math.min(
    RAID_CARRY - held,
    unreserved(bookings(world), b, RAID_GOOD),
  );
  if (n <= 0) return;
  addGoods(supplyPile(b), RAID_GOOD, -n);
  unit.carryGood = RAID_GOOD;
  unit.carryCount = held + n;
  const at = footprintCentre(footprintOf(b));
  alert(world, b.owner, at.x, at.y);
}

/** Send a laden soldier to the nearest store of its seat's that takes what
 * it carries. It keeps the load if there is none it can reach. */
function bringHome(world: World, unit: Unit): void {
  const stores = storesOf(world, unit.owner);
  const store = nearestStore(
    world,
    stores,
    tileOf(world, unit),
    unit.carryGood,
  );
  if (!store || !walkToDoor(world, unit, store)) return;
  orderState(world, unit).stashId = store.id;
}

/** Set the load down in the store, if the store takes it. */
function stash(world: World, unit: Unit, state: OrderState, store: Building) {
  stand(world, unit, state);
  const good = unit.carryGood;
  if (good === NO_GOOD || !accepts(store, good)) return;
  addGoods(store.stock, good, unit.carryCount);
  unit.carryGood = NO_GOOD;
  unit.carryCount = 0;
}

function tickPlunder(world: World): void {
  for (const unit of world.units.values()) {
    if (isDead(unit) || unit.inside || !unitDef(unit.kind).soldier) continue;
    const state = peekOrders(world, unit);
    if (state && state.raidId !== NO_ID) {
      const b = findBuilding(world, state.raidId);
      if (!b || !mayAssault(world, unit.owner, b.owner)) {
        stand(world, unit, state);
      } else if (reached(world, unit, state, b)) {
        takeRice(world, unit, state, b);
        if (isLaden(unit)) bringHome(world, unit);
      }
    } else if (state && state.stashId !== NO_ID) {
      const store = findBuilding(world, state.stashId);
      if (!store || store.owner !== unit.owner || !isLaden(unit)) {
        stand(world, unit, state);
      } else if (reached(world, unit, state, store)) {
        stash(world, unit, state, store);
      }
    } else if (isLaden(unit) && unit.order === Order.none) {
      bringHome(world, unit);
    }
  }
}

export function plunderSystem(): System {
  return {name: 'plunder', tick: tickPlunder};
}
