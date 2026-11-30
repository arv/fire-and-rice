/**
 * Who is building what. A site's builder holds the building's post
 * (`workerId`). A finished building being upgraded keeps its own worker
 * there, so the builder who installs the upgrade is kept apart, here.
 */
import {NO_GOOD} from '../defs/goods.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {dict, int} from '../schema.ts';
import {isDead, type Building, type Unit, type World} from '../world.ts';
import {workerOf} from './staffing.ts';
import {defineSlice, getSlice} from './system.ts';

/** By building being upgraded: its builder. */
export const crewSlice = defineSlice(
  'construction.crew',
  dict(int(0)),
  () => new Map<number, number>(),
);

/** A finished building with an upgrade going in. */
export function isUpgrading(b: Building): boolean {
  return !b.dead && b.state === State.built && b.upgrade !== 0;
}

/** A site, or a building being upgraded: somewhere a builder works. */
export function isWorks(b: Building): boolean {
  return !b.dead && (b.state === State.site || b.upgrade !== 0);
}

/** The builder who has this job, if one does. */
export function builderOf(world: World, b: Building): Unit | undefined {
  if (b.state === State.site) return workerOf(world, b);
  const id = getSlice(world, crewSlice).get(b.id);
  const u = id === undefined ? undefined : world.units.get(id);
  return u && !isDead(u) && u.homeId === b.id ? u : undefined;
}

export function setBuilder(world: World, b: Building, unit: Unit): void {
  unit.homeId = b.id;
  if (b.state === State.site) b.workerId = unit.id;
  else getSlice(world, crewSlice).set(b.id, unit.id);
}

/** Take the builder off a job; it keeps the hammer. */
export function releaseBuilder(world: World, b: Building): void {
  const builder = builderOf(world, b);
  if (b.state === State.site) b.workerId = NO_ID;
  else getSlice(world, crewSlice).delete(b.id);
  if (builder) {
    builder.homeId = NO_ID;
    builder.action = Action.idle;
  }
}

/** Whether an upgrade waits for a builder (a site's wait is its empty post,
 * staffing.ts). */
export function wantsCrew(world: World, b: Building): boolean {
  return isUpgrading(b) && !b.paused && !builderOf(world, b);
}

/** A settler arrives with a hammer to install an upgrade. */
export function joinCrew(world: World, unit: Unit, b: Building): void {
  if (unit.carryGood !== NO_GOOD) {
    unit.carryGood = NO_GOOD;
    unit.carryCount = 0;
  }
  unit.profession = Profession.builder;
  unit.kind = UnitTypeId.worker;
  setBuilder(world, b, unit);
}
