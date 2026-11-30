/**
 * Settlers on their way to be armed (task 2B), and the equipment they have
 * been promised. Logistics reads this: a trainee is not a free carrier, and
 * gear promised at a store is on nobody else's shelf. soldiers.ts runs it.
 */
import {goodEntries} from '../defs/goods.ts';
import {unitDef, UNIT_TYPE_IDS} from '../defs/units.ts';
import type {EntityId, GoodId, UnitTypeId} from '../ids/types.ts';
import {bool, dict, int, oneOf, record, type Infer} from '../schema.ts';
import type {World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

const TRAINEE = record({
  /** The headquarters or castle where it will be armed. */
  to: int(),
  unit: oneOf(UNIT_TYPE_IDS),
  /** It fills one of the building's orders, not "keep garrisons full". */
  ordered: bool(),
});
export type Trainee = Infer<typeof TRAINEE>;

/** By settler. */
export const traineesSlice = defineSlice(
  'people.trainees',
  dict(TRAINEE),
  () => new Map<EntityId, Trainee>(),
);

export function isTrainee(world: World, unitId: EntityId): boolean {
  return getSlice(world, traineesSlice).has(unitId);
}

/** The equipment that makes a settler into this soldier. */
export function gearOf(unit: UnitTypeId): [GoodId, number][] {
  return goodEntries(unitDef(unit).equipment ?? {});
}

/** How many of a good are promised at a building. */
export function gearPromised(
  world: World,
  building: EntityId,
  good: GoodId,
): number {
  let n = 0;
  for (const t of getSlice(world, traineesSlice).values()) {
    if (t.to !== building) continue;
    for (const [g, count] of gearOf(t.unit)) if (g === good) n += count;
  }
  return n;
}
