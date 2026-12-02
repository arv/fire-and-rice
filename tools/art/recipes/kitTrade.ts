/**
 * Helpers for the food, water and trade buildings (granary, fishery,
 * harbour, boat, market, sake brewery). Every helper returns plain parts.
 */
import type {PiecePart, Vec3} from './types.ts';

const DEGREES = 180 / Math.PI;

/** The pack's straight pieces, the axis they run along from their pivot,
 * and their length. */
const STICKS = {
  /** A squared timber, 0.36 m thick, along +z. */
  beam: {piece: 'SM_Gen_Bld_Beam_01', axis: 'z', length: 5},
  /** A straight rope, along +y. */
  rope: {piece: 'SM_Gen_Prop_Rope_01', axis: 'y', length: 3},
  /** A thin round pole, along +y. */
  pole: {piece: 'SM_Prop_Pole_01', axis: 'y', length: 5.15},
} as const;

/**
 * One of the pack's straight pieces laid from `a` to `b`, stretched to fit;
 * `thick` scales it across. The turn and tilt follow the order the preview
 * and the game use (about y, then x).
 */
export function stick(
  kind: keyof typeof STICKS,
  a: Vec3,
  b: Vec3,
  thick = 1,
): PiecePart {
  const {piece, axis, length} = STICKS[kind];
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const long = Math.hypot(dx, dy, dz);
  const flat = Math.hypot(dx, dz);
  const turn = flat > 1e-6 ? Math.atan2(dx, dz) * DEGREES : 0;
  if (axis === 'y') {
    // (0, 1, 0) leans by `tilt` towards +z, then turns.
    return {
      piece,
      at: a,
      turn,
      tilt: [Math.atan2(flat, dy) * DEGREES, 0],
      scale: [thick, long / length, thick],
    };
  }
  // (0, 0, 1) rises by `-tilt`, then turns.
  return {
    piece,
    at: a,
    turn,
    tilt: [-Math.atan2(dy, flat) * DEGREES, 0],
    scale: [thick, thick, long / length],
  };
}
