/**
 * A seat's people: how many there are, how many there may be, and the new
 * settlers who appear at the headquarters and at castles for a rice each
 * (hand-off section 4). Task 2B. Soldiers are in soldiers.ts, their
 * garrisons in garrisons.ts and their ranks in ranks.ts; this file's system
 * runs them all.
 */
import {buildingDef} from '../defs/buildings.ts';
import {
  BASE_POPULATION_CAP,
  RECRUIT_RICE,
  RECRUIT_TICKS,
} from '../defs/economy.ts';
import {addGoods} from '../defs/goods.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {ConsumerId, Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {
  isDead,
  spawnUnit,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {
  ejectGarrison,
  inHandSlice,
  postingsSlice,
  recruitsSettlers,
  tickGarrisons,
} from './garrisons.ts';
import {bookings, isStore, unreserved, type Bookings} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {doorIdx, storesOf} from './logisticsPlaces.ts';
import {consumerRank} from './logisticsPriorities.ts';
import {tickPromotions} from './ranks.ts';
import {applySetSmithyPriorities} from './smithing.ts';
import {
  applyAssembleSoldier,
  applyCancelSoldier,
  applySetKeepGarrisons,
  tickSoldiers,
} from './soldiers.ts';
import {stipendHold} from './stipendArrears.ts';
import {getSlice, type System} from './system.ts';
import {traineesSlice} from './trainees.ts';

/** Whether a unit is one of a seat's people: alive, and neither beast nor
 * boat. */
function isPerson(u: Unit): boolean {
  return (
    !isDead(u) && u.kind !== UnitTypeId.packHorse && u.kind !== UnitTypeId.boat
  );
}

/** A seat's people. Soldiers count against the cap, so the army and the
 * economy compete for it (Erik, 2026-11-30). */
export function populationOf(world: World, owner: Owner): number {
  let population = 0;
  for (const u of world.units.values()) {
    if (u.owner === owner && isPerson(u)) population++;
  }
  return population;
}

/** Every seat's people at once, by seat id. */
export function countPeople(world: World): number[] {
  const people = world.players.map(() => 0);
  for (const u of world.units.values()) {
    if (u.owner in people && isPerson(u)) people[u.owner]!++;
  }
  return people;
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

/** The pile a recruiting building pays from: the headquarters' shelves, or
 * the rice carriers have brought to a castle. */
function larder(b: Building): Building['stock'] {
  return isStore(b) ? b.stock : b.inputs;
}

/** Rice a recruiting building could pay with now. Rice a carrier has been
 * sent to fetch is spoken for. */
export function riceToHand(booked: Bookings, b: Building): number {
  return isStore(b)
    ? unreserved(booked, b, Good.rice)
    : (b.inputs[Good.rice] ?? 0);
}

/**
 * Whether a store may pay for a settler out of its shelves: not with rice
 * held for stipends, while the seat's order for rice puts recruiting below
 * them (stipendHold). A castle pays from rice carried to it, and carriers
 * already leave the held rice be (logisticsMatch.ts).
 */
function spareForRecruits(
  world: World,
  owner: Owner,
  booked: Bookings,
): boolean {
  const rank = (c: ConsumerId): number =>
    consumerRank(world, owner, Good.rice, c);
  if (rank(Consumer.recruitment) < rank(Consumer.stipends)) return true;
  const hold = stipendHold(world, owner);
  if (hold === 0) return true;
  let rice = 0;
  for (const store of storesOf(world, owner)) {
    rice += unreserved(booked, store, Good.rice);
  }
  return rice - hold >= RECRUIT_RICE;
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
    if (isStore(b) && !spareForRecruits(world, b.owner, booked)) continue;
    if (populationOf(world, b.owner) >= populationCapOf(world, b.owner)) {
      continue;
    }
    b.cycleTicks = RECRUIT_TICKS;
    b.progress++;
    if (b.progress < b.cycleTicks) continue;
    addGoods(larder(b), Good.rice, -RECRUIT_RICE);
    consume(world, b.owner, Good.rice, RECRUIT_RICE);
    arriveAt(world, b);
    b.progress = 0;
    b.cycleTicks = 0;
  }
}

export function populationSystem(): System {
  return {
    name: 'population',
    slices: [traineesSlice, postingsSlice, inHandSlice],
    commands: {
      [K.assembleSoldier]: applyAssembleSoldier,
      [K.cancelSoldier]: applyCancelSoldier,
      [K.setKeepGarrisons]: applySetKeepGarrisons,
      [K.setSmithyPriorities]: applySetSmithyPriorities,
    },
    tick(world) {
      recruit(world);
      tickSoldiers(world);
      tickGarrisons(world);
      tickPromotions(world);
    },
    unitRemoved(world, unit) {
      getSlice(world, traineesSlice).delete(unit.id);
      getSlice(world, postingsSlice).delete(unit.id);
      getSlice(world, inHandSlice).delete(unit.id);
    },
    buildingRemoved(world, building) {
      ejectGarrison(world, building);
    },
  };
}
