/**
 * Workers who ran to a watchtower when the enemy came: on the way there,
 * inside it at its bows, or running home from one that fell (watchtower.ts). Garrisons count them against the
 * tower's places and staffing leaves their posts to wait for them. The slice
 * has a file of its own so that neither of those has to import the tower.
 */
import type {EntityId} from '../ids/types.ts';
import {dict, int} from '../schema.ts';
import type {World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

/** By worker: the watchtower it is running to or is inside. */
export const bowmenSlice = defineSlice(
  'watchtower.bowmen',
  dict(int(0)),
  () => new Map<EntityId, EntityId>(),
  {addedLater: true},
);

/** By worker: the headquarters it is running to from a tower that fell.
 * Until it gets there it is not at work either. */
export const fleeingSlice = defineSlice(
  'watchtower.fleeing',
  dict(int(0)),
  () => new Map<EntityId, EntityId>(),
  {addedLater: true},
);

/** Whether a worker is away from its post: at a watchtower, on the way to
 * one, or running from one that fell. */
export function isAtTheBows(world: World, unitId: EntityId): boolean {
  return (
    getSlice(world, bowmenSlice).has(unitId) ||
    getSlice(world, fleeingSlice).has(unitId)
  );
}

/** How many workers each watchtower holds or is waiting for. */
export function bowmenByTower(world: World): Map<EntityId, number> {
  const out = new Map<EntityId, number>();
  for (const tower of getSlice(world, bowmenSlice).values()) {
    out.set(tower, (out.get(tower) ?? 0) + 1);
  }
  return out;
}
