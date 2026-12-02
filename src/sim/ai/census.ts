/**
 * The seat's own affairs, counted once per think: everything here is the
 * seat's to know, as its own screen would show it. Nothing about a rival is
 * read here (sight.ts is the only way to that).
 */
import {buildingDef} from '../defs/buildings.ts';
import {goodCount, goodEntries, type GoodAmounts} from '../defs/goods.ts';
import {professionDef} from '../defs/professions.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {BuildingTypeId, GoodId, Owner, TierId} from '../ids/types.ts';
import {
  bookings,
  inbound,
  isCarrier,
  isStore,
  unreserved,
  type Bookings,
} from '../systems/logisticsJobs.ts';
import {populationCapOf, populationOf} from '../systems/population.ts';
import {postOf} from '../systems/staffing.ts';
import {tierHeld} from '../tiers.ts';
import {isDead, type Building, type Unit, type World} from '../world.ts';

export interface Census {
  owner: Owner;
  /** Its standing buildings, sites included. */
  buildings: Building[];
  byType: Map<BuildingTypeId, Building[]>;
  /** Sites, and buildings with an upgrade going in. */
  works: Building[];
  /** Where its settlers appear: the headquarters, else a castle. */
  home: Building | undefined;
  tier: TierId;
  population: number;
  cap: number;
  /** Settlers without a trade. */
  carriers: number;
  /** Posts in finished buildings with nobody in them. */
  vacancies: number;
  /** Workers in a trade, builders included. */
  workers: number;
  soldiers: Unit[];
  /** Soldiers ordered and not yet armed. */
  training: number;
  booked: Bookings;
}

export function takeCensus(world: World, owner: Owner): Census {
  const buildings: Building[] = [];
  const byType = new Map<BuildingTypeId, Building[]>();
  const works: Building[] = [];
  let vacancies = 0;
  let training = 0;
  for (const b of world.buildings.values()) {
    if (b.owner !== owner || b.dead) continue;
    buildings.push(b);
    const list = byType.get(b.type);
    if (list) list.push(b);
    else byType.set(b.type, [b]);
    if (b.state === State.site || b.upgrade !== 0) works.push(b);
    training += b.training.length;
    if (
      b.state === State.built &&
      !b.paused &&
      b.workerId === NO_ID &&
      postOf(b) !== Profession.none
    ) {
      vacancies++;
    }
  }
  let carriers = 0;
  let workers = 0;
  const soldiers: Unit[] = [];
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u)) continue;
    if (unitDef(u.kind).soldier) soldiers.push(u);
    else if (isCarrier(u)) carriers++;
    else if (u.profession !== Profession.none) workers++;
  }
  const home =
    byType.get(B.headquarters)?.[0] ??
    byType.get(B.castle)?.find(b => b.state === State.built) ??
    buildings[0];
  return {
    owner,
    buildings,
    byType,
    works,
    home,
    tier: tierHeld(buildings, owner),
    population: populationOf(world, owner),
    cap: populationCapOf(world, owner),
    carriers,
    vacancies,
    workers,
    soldiers,
    training,
    booked: bookings(world),
  };
}

export function allOf(census: Census, type: BuildingTypeId): Building[] {
  return census.byType.get(type) ?? [];
}

export function builtOf(census: Census, type: BuildingTypeId): Building[] {
  return allOf(census, type).filter(b => b.state === State.built);
}

/** Whether a finished building works, or rests at the seat's own word: a
 * paused one has no worker, and gets one again when it is woken. */
export function canWork(b: Building): boolean {
  return b.workerId !== NO_ID || b.paused;
}

/** Whether a finished one works or rests. */
export function isManned(census: Census, type: BuildingTypeId): boolean {
  return builtOf(census, type).some(canWork);
}

/** A good on its shelves that nobody has booked. */
export function inStore(census: Census, good: GoodId): number {
  let n = 0;
  for (const b of census.buildings) {
    if (b.state !== State.built || !isStore(b)) continue;
    n += Math.max(0, unreserved(census.booked, b, good));
  }
  return n;
}

/** A good lying at its doors, on the way to somewhere. */
export function atDoors(census: Census, good: GoodId): number {
  let n = 0;
  for (const b of census.buildings) n += goodCount(b.outputs, good);
  return n;
}

/** What sites and upgrades still wait for that nobody is bringing. */
export function owed(census: Census, good: GoodId): number {
  let n = 0;
  for (const b of census.works) {
    n += Math.max(
      0,
      goodCount(b.needs, good) - inbound(census.booked, b.id, good),
    );
  }
  return n;
}

/** What is there to start something new with. */
export function toSpare(census: Census, good: GoodId): number {
  return inStore(census, good) + atDoors(census, good) - owed(census, good);
}

/** The goods of a cost there is not enough of, allowing `short` of each to
 * be still coming. */
export function lacking(
  census: Census,
  cost: GoodAmounts,
  short = 0,
): GoodId[] {
  return goodEntries(cost)
    .filter(([good, n]) => toSpare(census, good) < n - short)
    .map(([good]) => good);
}

/** Tools of one kind that no standing or planned post has a claim on. */
export function spareTools(census: Census, tool: GoodId): number {
  let claimed = 0;
  for (const b of census.buildings) {
    const def = buildingDef(b.type);
    if (def.workers === 0 || professionDef(def.worker).tool !== tool) continue;
    if (b.state === State.site || b.workerId === NO_ID) claimed++;
  }
  return inStore(census, tool) - claimed;
}

/** The middle of a building. */
export function centreOf(b: {type: BuildingTypeId; x: number; y: number}): {
  x: number;
  y: number;
} {
  return footprintCentre(footprintOf(b));
}
