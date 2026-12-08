import {addGoods, goodCount} from '../defs/goods.ts';
/**
 * Boats move goods between a seat's own harbours (hand-off section 3), and
 * choose their loads as carriers do: nothing is for the player to set (Erik,
 * 2026-12-01). When the matcher (logisticsMatch.ts) finds that a good is
 * wanted somewhere that it would reach sooner by sea, it sends a carrier
 * with it to the nearer harbour's quay; a boat takes it to the other one and
 * puts it ashore at its door, where carriers take it on like any other good.
 *
 * Each manned harbour has a boat. A boat takes up to its load for one
 * harbour at a time. It sails when it is full, when nobody is on the way to
 * the quay with more for there, or when it has waited long enough. With
 * nothing aboard it goes to fetch what has waited longest where no boat is
 * coming, and with nothing to fetch it goes home.
 *
 * A boat also fetches what its own harbour imports (harbour.ts), and that
 * comes first: with nothing aboard it makes for home when its harbour is
 * about to buy, and takes on no goods there until it has been.
 *
 * Only a harbour that is manned and not paused is given new goods. What is
 * already waiting or aboard is still carried.
 */
import {BOAT_WAIT_TICKS, HARBOUR_HANDLING_COST} from '../defs/logistics.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {unitDef, WALK_SPEED} from '../defs/units.ts';
import {footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {EntityId, Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {berthOf, NO_WAY, sailCost, seaRoute} from '../sea.ts';
import {
  findBuilding,
  isDead,
  killUnit,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {aboutToBuy} from './harbour.ts';
import {quayBound} from './logisticsJobs.ts';
import {buildIn} from './logisticsLedger.ts';
import {
  boatsByHome,
  boatsSlice,
  cargoSlice,
  loadOf,
  lyingAtHome,
  quaySlice,
  type BoatState,
  type Consignment,
} from './shippingState.ts';
import {workerOf} from './staffing.ts';
import {getSlice, type System} from './system.ts';

function isStanding(b: Building | undefined): b is Building {
  return (
    !!b &&
    !b.dead &&
    b.type === BuildingTypeId.harbour &&
    b.state === State.built
  );
}

function harbourAt(world: World, id: EntityId): Building | undefined {
  const b = findBuilding(world, id);
  return isStanding(b) ? b : undefined;
}

const berth = (world: World, b: Building): number =>
  berthOf(world.map, footprintOf(b));

/** A seat's harbours that take new goods: finished, manned, not paused. */
export function openHarbours(world: World, owner: Owner): Building[] {
  const out: Building[] = [];
  for (const b of world.buildings.values()) {
    if (b.owner === owner && isStanding(b) && !b.paused && workerOf(world, b)) {
      out.push(b);
    }
  }
  return out;
}

/** What getting a good from one harbour to another by boat counts as, in the
 * walking cost carriers are matched by, or undefined with no way by sea. */
export function passageCost(
  world: World,
  from: Building,
  to: Building,
): number | undefined {
  const a = berth(world, from);
  const z = berth(world, to);
  if (a < 0 || z < 0) return undefined;
  const sea = sailCost(world, a, z);
  if (sea === NO_WAY) return undefined;
  const faster =
    unitDef(UnitTypeId.boat).speed / unitDef(UnitTypeId.settler).speed;
  return Math.round(sea / faster) + HARBOUR_HANDLING_COST;
}

/** A new boat for each manned harbour that has none. */
function launch(world: World): void {
  const boats = getSlice(world, boatsSlice);
  const homes = boatsByHome(world);
  for (const b of world.buildings.values()) {
    if (!isStanding(b) || homes.has(b.id) || !workerOf(world, b)) continue;
    const at = berth(world, b);
    if (at < 0) continue;
    const {size} = world.map;
    const unit = spawnUnit(
      world,
      UnitTypeId.boat,
      b.owner,
      (at % size) + 0.5,
      ((at / size) | 0) + 0.5,
    );
    boats.set(unit.id, {home: b.id, at: b.id, bound: NO_ID});
    getSlice(world, cargoSlice).set(unit.id, []);
  }
}

/** The tile a boat is on. */
function tileOfBoat(world: World, unit: Unit): number {
  return Math.floor(unit.y) * world.map.size + Math.floor(unit.x);
}

/** Set a course for a harbour. False if there is no way there. */
function setSail(
  world: World,
  unit: Unit,
  boat: BoatState,
  to: Building,
): boolean {
  const route = seaRoute(world, tileOfBoat(world, unit), berth(world, to));
  if (route === null) return false;
  unit.path = route;
  unit.pathIdx = 0;
  boat.at = NO_ID;
  boat.bound = to.id;
  return true;
}

/** One tick's sailing. True on arrival. */
function sail(world: World, unit: Unit): boolean {
  const {size} = world.map;
  let left = (WALK_SPEED * unitDef(unit.kind).speed) / TICKS_PER_SECOND;
  while (left > 0 && unit.pathIdx < unit.path.length) {
    const next = unit.path[unit.pathIdx]!;
    const dx = (next % size) + 0.5 - unit.x;
    const dy = ((next / size) | 0) + 0.5 - unit.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= left) {
      unit.x += dx;
      unit.y += dy;
      unit.pathIdx++;
      left -= dist;
    } else {
      unit.x += (dx / dist) * left;
      unit.y += (dy / dist) * left;
      left = 0;
    }
  }
  return unit.pathIdx >= unit.path.length;
}

/** Put ashore all that is aboard, at the harbour the boat lies at: at its
 * door for carriers to take on, or inside if it is the harbour that wanted
 * it. */
function unload(world: World, harbour: Building, cargo: Consignment[]): void {
  for (const {good, count, dest} of cargo) {
    if (dest !== harbour.id) addGoods(harbour.outputs, good, count);
    else if (goodCount(harbour.needs, good) >= count) {
      buildIn(world, harbour, good, count);
    } else addGoods(harbour.inputs, good, count);
  }
  cargo.length = 0;
}

/** Move what the boat has room for from the quay aboard: all of it for the
 * same harbour as what is aboard, or else as what has waited longest. */
function load(world: World, harbour: Building, cargo: Consignment[]): void {
  const waiting = getSlice(world, quaySlice).get(harbour.id);
  if (!waiting) return;
  const bound = cargo[0]?.to ?? waiting[0]?.to;
  let room = unitDef(UnitTypeId.boat).carry - loadOf(cargo);
  for (let i = 0; i < waiting.length && room > 0; i++) {
    const line = waiting[i]!;
    if (line.to !== bound) continue;
    const n = Math.min(room, line.count);
    addGoods(harbour.quay, line.good, -n);
    cargo.push({...line, count: n});
    line.count -= n;
    room -= n;
    if (line.count === 0) waiting.splice(i--, 1);
  }
  if (waiting.length === 0) getSlice(world, quaySlice).delete(harbour.id);
}

/** The harbour an empty boat should fetch from: of those where more waits
 * than the boats there or on the way can take, the one whose goods have
 * waited longest, that it can reach. */
function toFetch(world: World, unit: Unit): Building | undefined {
  const boats = getSlice(world, boatsSlice);
  const cargo = getSlice(world, cargoSlice);
  const {carry} = unitDef(UnitTypeId.boat);
  let best: Building | undefined;
  let oldest = Infinity;
  for (const [id, lines] of getSlice(world, quaySlice)) {
    const b = harbourAt(world, id);
    if (!b || b.owner !== unit.owner) continue;
    let taken = 0;
    for (const [other, boat] of boats) {
      if (other === unit.id) continue;
      const empty = (cargo.get(other)?.length ?? 0) === 0;
      // One that is out fetching an import takes nothing from its quay.
      const out =
        lyingAtHome(world, other, boat) &&
        (harbourAt(world, boat.home)?.cycleTicks ?? 0) > 0;
      if (!out && (boat.at === id || (boat.bound === id && empty))) {
        taken += carry;
      }
    }
    if (loadOf(lines) <= taken) continue;
    const since = lines[0]!.since;
    if (since >= oldest) continue;
    if (sailCost(world, tileOfBoat(world, unit), berth(world, b)) === NO_WAY) {
      continue;
    }
    best = b;
    oldest = since;
  }
  return best;
}

/** A boat lying at a harbour: trade there, and decide where to go. */
function atQuay(
  world: World,
  unit: Unit,
  boat: BoatState,
  harbour: Building,
  cargo: Consignment[],
): void {
  if (cargo[0]?.to === harbour.id) unload(world, harbour, cargo);
  const home = harbourAt(world, boat.home);
  if (cargo.length === 0 && home && aboutToBuy(world, home)) {
    if (home.id !== harbour.id) setSail(world, unit, boat, home);
    return;
  }
  load(world, harbour, cargo);
  const first = cargo[0];
  if (first) {
    const to = harbourAt(world, first.to);
    if (!to) return;
    const waited = world.tick - Math.min(...cargo.map(c => c.since));
    if (
      loadOf(cargo) >= unitDef(unit.kind).carry ||
      waited >= BOAT_WAIT_TICKS ||
      !quayBound(world, harbour.id, to.id)
    ) {
      // With no way there by sea any more, it is put back ashore here.
      if (!setSail(world, unit, boat, to)) unload(world, harbour, cargo);
    }
    return;
  }
  const fetch = toFetch(world, unit);
  if (fetch) {
    if (fetch.id !== harbour.id) setSail(world, unit, boat, fetch);
    return;
  }
  if (home && home.id !== harbour.id) setSail(world, unit, boat, home);
}

/** Harbours that have gone: goods waiting for one go back to the door they
 * wait at, and a boat sailing to one makes for home with what it has. */
function settleLost(world: World): void {
  const quays = getSlice(world, quaySlice);
  for (const [id, lines] of quays) {
    const here = harbourAt(world, id);
    if (!here) continue;
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]!;
      if (harbourAt(world, line.to)) continue;
      addGoods(here.quay, line.good, -line.count);
      addGoods(here.outputs, line.good, line.count);
      lines.splice(i, 1);
    }
    if (lines.length === 0) quays.delete(id);
  }
}

function tickBoat(world: World, unit: Unit, boat: BoatState): void {
  const cargo = getSlice(world, cargoSlice).get(unit.id)!;
  const home = harbourAt(world, boat.home);
  if (!home) return;
  for (const line of cargo) {
    if (!harbourAt(world, line.to)) line.to = home.id;
  }
  if (boat.bound !== NO_ID) {
    unit.action = Action.walk;
    const to = harbourAt(world, boat.bound);
    if (!to) {
      if (!setSail(world, unit, boat, home)) {
        killUnit(world, unit);
      }
    } else if (sail(world, unit)) {
      boat.at = to.id;
      boat.bound = NO_ID;
      unit.path = [];
      unit.pathIdx = 0;
    }
    return;
  }
  // Out fetching an import: its harbour moves it (harbour.ts).
  if (home.cycleTicks > 0 && lyingAtHome(world, unit.id, boat)) return;
  unit.action = Action.idle;
  const here = harbourAt(world, boat.at);
  if (here) atQuay(world, unit, boat, here, cargo);
  // The harbour it lay at has gone from under it.
  else if (!setSail(world, unit, boat, home)) killUnit(world, unit);
}

function tickShipping(world: World): void {
  settleLost(world);
  launch(world);
  for (const [id, boat] of getSlice(world, boatsSlice)) {
    const unit = world.units.get(id);
    if (unit && !isDead(unit)) tickBoat(world, unit, boat);
  }
}

/** What a harbour's boat is doing, for tests. */
export function boatOf(
  world: World,
  harbour: EntityId,
): {unit: Unit; state: BoatState; load: number} | undefined {
  const own = boatsByHome(world).get(harbour);
  if (!own) return undefined;
  const load = loadOf(getSlice(world, cargoSlice).get(own.unit.id) ?? []);
  return {...own, load};
}

export function shippingSystem(): System {
  return {
    name: 'shipping',
    slices: [quaySlice, cargoSlice, boatsSlice],
    tick: tickShipping,
    buildingRemoved(world, building) {
      // What waited on its quay is lost with it (loseBuildingGoods), and so
      // is its boat, with what is aboard.
      getSlice(world, quaySlice).delete(building.id);
      for (const [id, boat] of getSlice(world, boatsSlice)) {
        const unit = world.units.get(id);
        if (boat.home === building.id && unit) killUnit(world, unit);
      }
    },
    // What a boat had aboard is written off with it (loseUnitGoods).
    unitRemoved(world, unit) {
      getSlice(world, boatsSlice).delete(unit.id);
    },
  };
}
