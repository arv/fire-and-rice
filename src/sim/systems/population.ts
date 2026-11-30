/**
 * A seat's people: how many there are, how many there may be, and the new
 * settlers who appear at the headquarters and at castles for a rice each
 * (hand-off section 4). Task 2B.
 */
import {buildingDef} from '../defs/buildings.ts';
import {
  BASE_POPULATION_CAP,
  RECRUIT_RICE,
  RECRUIT_TICKS,
} from '../defs/economy.ts';
import {addGoods} from '../defs/goods.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {isDead, spawnUnit, type Building, type World} from '../world.ts';
import {bookings, isStore, unreserved, type Bookings} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import type {System} from './system.ts';

/**
 * A seat's people. Whether soldiers count against the cap is an open
 * question (docs/rebuild/plan.md); they count here until it is answered.
 */
export function populationOf(world: World, owner: Owner): number {
  let population = 0;
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u)) continue;
    if (u.kind !== UnitTypeId.packHorse && u.kind !== UnitTypeId.boat) {
      population++;
    }
  }
  return population;
}

export function populationCapOf(world: World, owner: Owner): number {
  let cap = BASE_POPULATION_CAP;
  for (const b of world.buildings.values()) {
    if (b.dead || b.owner !== owner || b.state !== BuildingState.built) {
      continue;
    }
    cap += buildingDef(b.type).popCap;
  }
  return cap;
}

/** Whether settlers appear here: the headquarters or a finished castle. */
export function recruitsSettlers(b: Building): boolean {
  return (
    !b.dead && b.state === BuildingState.built && buildingDef(b.type).recruits
  );
}

/** The pile a recruiting building pays from: the headquarters' shelves, or
 * the rice carriers have brought to a castle. */
function larder(b: Building): Building['stock'] {
  return isStore(b) ? b.stock : b.inputs;
}

/** Rice a recruiting building could pay with now. Rice a carrier has been
 * sent to fetch is spoken for. */
function riceToHand(booked: Bookings, b: Building): number {
  return isStore(b)
    ? unreserved(booked, b, Good.rice)
    : (b.inputs[Good.rice] ?? 0);
}

/** A new settler steps out of the door. */
function arriveAt(world: World, b: Building): void {
  const door = doorIdx(world, b);
  const {size} = world.map;
  spawnUnit(
    world,
    UnitTypeId.settler,
    b.owner,
    (door % size) + 0.5,
    ((door / size) | 0) + 0.5,
  );
}

/**
 * Each recruiting building counts toward its next settler while it has the
 * rice and the seat has room, and pays as the settler appears. The count is
 * the building's cycle, which its panel shows; short of rice or room, it
 * holds where it is.
 */
function recruit(world: World): void {
  let booked: Bookings | undefined;
  for (const b of world.buildings.values()) {
    if (!recruitsSettlers(b) || b.paused) continue;
    if (!world.players[b.owner]?.alive) continue;
    booked ??= bookings(world);
    if (riceToHand(booked, b) < RECRUIT_RICE) continue;
    if (populationOf(world, b.owner) >= populationCapOf(world, b.owner)) {
      continue;
    }
    b.cycleTicks = RECRUIT_TICKS;
    b.progress++;
    if (b.progress < b.cycleTicks) continue;
    addGoods(larder(b), Good.rice, -RECRUIT_RICE);
    consume(world, Good.rice, RECRUIT_RICE);
    arriveAt(world, b);
    b.progress = 0;
    b.cycleTicks = 0;
  }
}

export function populationSystem(): System {
  return {name: 'population', tick: recruit};
}
