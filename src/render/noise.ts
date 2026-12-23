import {hash2, latticeNoise} from '../shared/math.ts';

/**
 * Smooth value noise in [0,1] over world coordinates, one feature every
 * `scale` tiles: the ground's source of organic wobble.
 */
export function vnoise(
  seed: number,
  x: number,
  y: number,
  scale: number,
): number {
  return latticeNoise(x / scale, y / scale, (cx, cy) =>
    hash2(seed + cx * 149, seed * 11 + cy * 331),
  );
}
