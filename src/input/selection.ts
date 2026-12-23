/** What a selection gesture does to the units already selected. */
import type {EntityId} from '../sim/ids/types';

/**
 * A click or a band without Shift replaces the selection. With Shift, a band
 * adds what it caught, and a click on a unit already selected takes it out.
 */
export function combine(
  held: readonly EntityId[],
  caught: readonly EntityId[],
  shift: boolean,
  click: boolean,
): EntityId[] {
  if (!shift) return [...caught];
  const out = new Set(held);
  for (const id of caught) {
    if (click && out.has(id)) out.delete(id);
    else out.add(id);
  }
  return [...out];
}

/** Whether two plain values say the same. */
export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
