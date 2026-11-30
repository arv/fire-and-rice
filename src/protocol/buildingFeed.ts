/**
 * The buildings section of a structural update, as a delta: only the
 * buildings that changed since the last one. A production cycle moves some
 * building or other at every update, so sending the whole list each time
 * cost more than the units did. And where all that moved is a progress bar,
 * only the bar is sent.
 */
import type {EntityId} from '../sim/ids/types.ts';
import type {BuildingSnap, BuildingsUpdate} from './messages.ts';

/** One per receiver. The caller must deliver every update it takes. */
export class BuildingFeed {
  /** Each building as last sent: everything but the bars, and the bars. */
  #sent = new Map<EntityId, {body: string; bars: string}>();
  #fresh = true;

  /** What the receiver is owed to hold `now`, or undefined for nothing. */
  next(now: readonly BuildingSnap[]): BuildingsUpdate | undefined {
    const changed: BuildingSnap[] = [];
    const bars: BuildingsUpdate['bars'] = [];
    const present = new Set<EntityId>();
    for (const b of now) {
      present.add(b.id);
      const {build01, progress01, ...rest} = b;
      const next = {
        body: JSON.stringify(rest),
        bars: `${build01},${progress01}`,
      };
      const last = this.#sent.get(b.id);
      if (last?.body !== next.body) changed.push(b);
      else if (last.bars !== next.bars) {
        bars.push([b.id, build01, progress01]);
      } else continue;
      this.#sent.set(b.id, next);
    }
    const removed: EntityId[] = [];
    for (const id of this.#sent.keys()) {
      if (!present.has(id)) removed.push(id);
    }
    for (const id of removed) this.#sent.delete(id);
    const all = this.#fresh;
    this.#fresh = false;
    if (!all && changed.length + bars.length + removed.length === 0) {
      return undefined;
    }
    return {all, changed, bars, removed};
  }
}

/** Apply an update to a receiver's copy. */
export function applyBuildings(
  buildings: Map<EntityId, BuildingSnap>,
  update: BuildingsUpdate,
): void {
  if (update.all) buildings.clear();
  for (const id of update.removed) buildings.delete(id);
  for (const b of update.changed) buildings.set(b.id, b);
  for (const [id, build01, progress01] of update.bars) {
    const b = buildings.get(id);
    // A new object: whoever compares by identity sees the change.
    if (b) buildings.set(id, {...b, build01, progress01});
  }
}
