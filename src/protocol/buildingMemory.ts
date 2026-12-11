/**
 * A seat's memory of its rivals' buildings: each as it stood the last time
 * any of its ground was in sight. A camp does not walk away, but nor does a
 * seat watch it being built from across the map. The server keeps one for
 * each seat it tells (server/src/sync.ts), and a view that is handed the
 * whole world (a solo game, a replay) keeps its own (render/fog.ts).
 */
import type {EntityId, Owner} from '../sim/ids/types.ts';
import type {BuildingSnap} from './messages.ts';

/** As much of a building as the memory asks after. */
export interface Placed {
  id: EntityId;
  owner: Owner;
}

/**
 * Look over the buildings standing now. A rival's in sight is remembered as
 * `keep` makes it; one remembered whose ground is in sight and that stands no
 * more is forgotten. Destroyed out of sight, the memory holds until the seat
 * looks again. True if the memory changed.
 */
export function remember<B extends Placed>(
  memory: Map<EntityId, BuildingSnap>,
  standing: Iterable<B>,
  seat: Owner,
  inSight: (b: B | BuildingSnap) => boolean,
  keep: (b: B) => BuildingSnap,
): boolean {
  let changed = false;
  const rivals = new Set<EntityId>();
  for (const b of standing) {
    if (b.owner === seat) continue;
    rivals.add(b.id);
    if (!inSight(b)) continue;
    const kept = keep(b);
    changed ||= memory.get(b.id) !== kept;
    memory.set(b.id, kept);
  }
  for (const [id, b] of memory) {
    if (rivals.has(id) || !inSight(b)) continue;
    memory.delete(id);
    changed = true;
  }
  return changed;
}
