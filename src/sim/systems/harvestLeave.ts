/**
 * The ashigaru away at the harvest. policies.ts sends them and takes them
 * back; garrisons.ts holds their places and the snapshot counts them. The
 * slice has a file of its own so that neither of those two has to import the
 * other.
 */
import type {EntityId} from '../ids/types.ts';
import {dict, int} from '../schema.ts';
import type {World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

/** By soldier: the building he left, and comes back to in winter. */
export const awayInAutumnSlice = defineSlice(
  'policies.harvestLeave',
  dict(int(0)),
  () => new Map<EntityId, EntityId>(),
);

/** How many are away from each building. */
export function awayByBuilding(world: World): Map<EntityId, number> {
  const out = new Map<EntityId, number>();
  for (const home of getSlice(world, awayInAutumnSlice).values()) {
    out.set(home, (out.get(home) ?? 0) + 1);
  }
  return out;
}
