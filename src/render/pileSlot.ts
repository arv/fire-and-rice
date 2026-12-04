/**
 * Where one good lies in a pile, or will lie, for whoever takes it up or
 * sets it down there (handover.ts), and what the piles are told of goods
 * changing hands (buildings.ts).
 */
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import type {GoodId, PileId} from '../sim/ids/types.ts';
import {STOOP_REACH} from './art/carryClips.ts';

export interface PileSlot {
  /** Its base, in tiles, and its turn about the vertical. */
  x: number;
  y: number;
  z: number;
  turn: number;
  /** Where whoever handles it stands, and the way that one faces. */
  standX: number;
  standZ: number;
  heading: number;
}

export function emptySlot(): PileSlot {
  return {x: 0, y: 0, z: 0, turn: 0, standX: 0, standZ: 0, heading: 0};
}

/** How far ahead of whoever handles a load its hands meet it, in tiles. */
export const REACH = STOOP_REACH / METRES_PER_TILE;

/** The camera looks north. Whoever would turn its back on it to handle a
 * load before a pile, by more than this (the cosine of how far its back is
 * from square to it), stands at an end of the pile instead, where it is
 * seen from the side or the front. */
const BACK_TURNED = 0.5;
/** The cosine of the most it turns from the way it came to face a load from
 * an end of the pile: further round than this and it stands before the
 * pile, whichever way that turns its back. */
const SHARPEST_TURN = Math.cos((110 * Math.PI) / 180);

/**
 * The side of a load in a pile somebody stands on to handle it: 0 before the
 * pile, facing its wall; -1 at the end the pile grows to, facing along the
 * wall; 1 at its other end, facing back along it. (`alongX`, `alongZ`) and
 * (`outX`, `outZ`) are the pile's directions (piles.ts), `near` and `far`
 * whether the load can be reached from those ends with nothing in the way,
 * and (`wayX`, `wayZ`) is the way it comes to the load, of any length.
 *
 * Before the pile is its place, unless that turns its back on the camera:
 * then an end, the one that asks the smaller turn of it, and neither if that
 * would have its back to the camera more than standing before the pile.
 */
export function standSide(
  alongX: number,
  alongZ: number,
  outX: number,
  outZ: number,
  near: boolean,
  far: boolean,
  wayX: number,
  wayZ: number,
): -1 | 0 | 1 {
  if (outZ <= BACK_TURNED) return 0;
  const length = Math.hypot(wayX, wayZ);
  // How nearly the way it faces at the near end is the way it came, as a
  // cosine; at the far end it is the opposite.
  const turn = length > 0 ? (alongX * wayX + alongZ * wayZ) / length : 0;
  // At the near end it looks along the wall, at the far end back along it.
  const nearSeen = near && alongZ > -outZ;
  const farSeen = far && -alongZ > -outZ;
  if (nearSeen && (turn >= 0 || !farSeen)) {
    return turn >= SHARPEST_TURN ? -1 : 0;
  }
  if (farSeen) return -turn >= SHARPEST_TURN ? 1 : 0;
  return 0;
}

/** How far round toward the side it came from somebody stands who has to
 * stand before a pile with its back to the camera: its body then hides
 * neither its hands nor the load. */
const ASLANT = (40 * Math.PI) / 180;
/** Half the room somebody takes up standing, in tiles. */
export const BODY = 0.05;

/**
 * Where whoever handles the load at `slot` stands, and the way it faces: a
 * hand's reach from the load, on the side `standSide` gives. `depth` is the
 * load's, away from the wall: it stands clear of what is too deep to reach
 * the middle of (a horse). The rest is as for `standSide`, with where it
 * comes from in place of its way.
 */
export function placeStand(
  slot: PileSlot,
  alongX: number,
  alongZ: number,
  outX: number,
  outZ: number,
  near: boolean,
  far: boolean,
  depth: number,
  fromX: number,
  fromZ: number,
): void {
  const wayX = slot.x - fromX;
  const wayZ = slot.z - fromZ;
  const side = standSide(alongX, alongZ, outX, outZ, near, far, wayX, wayZ);
  let dirX = side * alongX;
  let dirZ = side * alongZ;
  let off = REACH;
  if (side === 0) {
    // Before the pile; aslant where that turns its back on the camera.
    const clear = depth / 2 + BODY;
    const slant = outZ > BACK_TURNED ? ASLANT : 0;
    const aside =
      alongX * wayX + alongZ * wayZ > 0 ? -Math.sin(slant) : Math.sin(slant);
    dirX = outX * Math.cos(slant) + alongX * aside;
    dirZ = outZ * Math.cos(slant) + alongZ * aside;
    if (clear > REACH) off = clear / Math.cos(slant);
  }
  slot.standX = slot.x + dirX * off;
  slot.standZ = slot.z + dirZ * off;
  slot.heading = Math.atan2(-dirX, -dirZ);
}

export interface Piles {
  /**
   * Where a good lies in the pile of the building whose door is on a tile:
   * `index` -1 is the last of that good there now, -2 the one under or
   * beside it. From 0 on it is one of `more` yet to be set down there: 0
   * the first of them, as the pile will be with them all. One that is not
   * drawn in the pile (a store shows a few of each) is in the doorway.
   * Whoever handles it comes from (`fromX`, `fromZ`), which says on which
   * side of it to stand (standSide). False if there is no such building in
   * sight.
   */
  slot(
    doorX: number,
    doorY: number,
    pile: PileId,
    good: GoodId,
    index: number,
    more: number,
    fromX: number,
    fromZ: number,
    out: PileSlot,
  ): boolean;
  /**
   * So many of a good have left that pile (`delta` under 0) or joined it,
   * as the unit rows of `tick` first showed: drawn so from now, until the
   * buildings are told afresh as of that tick or later, which has it.
   */
  correct(
    doorX: number,
    doorY: number,
    pile: PileId,
    good: GoodId,
    delta: number,
    tick: number,
  ): void;
}
