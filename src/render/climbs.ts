/**
 * Going up a watchtower's ladder. The sim has whoever it lets in up at the
 * bows at once (sim/systems/watchtower.ts); the view climbs them there: up
 * the ladder from its foot to its top, facing it, and then across the deck
 * to their place. None of this goes back to the sim.
 */
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import type {Lookout} from './lookouts.ts';

/** Tiles of height climbed a second: a hurried 2 m. */
export const CLIMB_SPEED = 2 / METRES_PER_TILE;
/** Tiles a second across the deck. */
const DECK_PACE = 1.4 / METRES_PER_TILE;

/** Where a climber is drawn. */
export interface ClimbPose {
  x: number;
  y: number;
  floor: number;
  heading: number;
  /** On the rungs, and how far up them in metres, which sets the climb's
   * hands and feet; or else walking at `speed` tiles a second. */
  onLadder: boolean;
  risen: number;
  speed: number;
}

/**
 * Where one who set off up `ladder` (its foot, then its top) for `place`
 * on the deck is, `went` seconds on; null once there.
 */
export function climbAt(
  ladder: readonly [Lookout, Lookout],
  place: Lookout,
  went: number,
): ClimbPose | null {
  const [foot, top] = ladder;
  const high = top.floor - foot.floor;
  const up = high / CLIMB_SPEED;
  if (went < up) {
    const u = Math.max(0, went) / up;
    return {
      x: foot.x + (top.x - foot.x) * u,
      y: foot.y + (top.y - foot.y) * u,
      floor: foot.floor + high * u,
      heading: foot.heading,
      onLadder: true,
      risen: high * u * METRES_PER_TILE,
      speed: 0,
    };
  }
  const dx = place.x - top.x;
  const dy = place.y - top.y;
  const across = Math.hypot(dx, dy) / DECK_PACE;
  if (went >= up + across) return null;
  const u = (went - up) / across;
  return {
    x: top.x + dx * u,
    y: top.y + dy * u,
    floor: top.floor + (place.floor - top.floor) * u,
    heading: Math.atan2(dx, dy),
    onLadder: false,
    risen: high * METRES_PER_TILE,
    speed: DECK_PACE,
  };
}
