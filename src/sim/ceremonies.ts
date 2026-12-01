/**
 * Whom a tea ceremony raises (hand-off section 4): a samurai at rank 2 or 3
 * in the nearest military building that holds one. The sim holds ceremonies
 * by this and the tea house's panel says it ahead.
 */
import {CEREMONY_MAX_RANK, CEREMONY_MIN_RANK} from './defs/combat.ts';
import {footprintCentre, footprintOf} from './footprint.ts';
import type {BuildingTypeId, UnitTypeId} from './ids/types.ts';
import * as U from './ids/unitTypeIdEnum.ts';

export function mayBeHonoured(soldier: {
  kind: UnitTypeId;
  rank: number;
}): boolean {
  return (
    soldier.kind === U.samurai &&
    soldier.rank >= CEREMONY_MIN_RANK &&
    soldier.rank < CEREMONY_MAX_RANK
  );
}

interface Placed {
  type: BuildingTypeId;
  x: number;
  y: number;
}

/** The nearest of these to a tea house, measured straight from middle to
 * middle; of two as near, the one listed first. */
export function nearestTo<T extends Placed>(
  house: Placed,
  buildings: Iterable<T>,
): T | undefined {
  const from = footprintCentre(footprintOf(house));
  let best: T | undefined;
  let bestDist = Infinity;
  for (const b of buildings) {
    const c = footprintCentre(footprintOf(b));
    const dist = (c.x - from.x) ** 2 + (c.y - from.y) ** 2;
    if (dist < bestDist) {
      best = b;
      bestDist = dist;
    }
  }
  return best;
}
