/**
 * The arrows in the air between a watchtower's deck and those it shoots at.
 * The sim strikes on the beat and sends no arrow; the view draws one loosed
 * with the bow (render/art/archerClips.ts) and landing as the sim strikes.
 * Nothing is kept: where each arrow is follows from the shot's moment.
 */
import {LOOSE} from './art/archerClips.ts';

/** How high the flight rises over the straight line, for each tile of it. */
const RISE = 0.06;

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Where an arrow is `moment` of the way through its shot (0 to 1, the loose
 * at `LOOSE` and the strike at 1), and the way it points; null while it is
 * still on the string. */
export function arrowAt(
  from: Point,
  to: Point,
  moment: number,
): {at: Point; way: Point} | null {
  if (moment < LOOSE || moment >= 1) return null;
  const u = (moment - LOOSE) / (1 - LOOSE);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const arc = RISE * Math.hypot(dx, dz);
  return {
    at: {
      x: from.x + dx * u,
      y: from.y + dy * u + arc * 4 * u * (1 - u),
      z: from.z + dz * u,
    },
    // The slope of the flight where it is.
    way: {x: dx, y: dy + arc * 4 * (1 - 2 * u), z: dz},
  };
}
