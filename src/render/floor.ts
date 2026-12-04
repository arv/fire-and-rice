/** How high a building's floor stands. */
import {forEachFootprintTile, type Footprint} from '../sim/footprint.ts';
import type {MapView} from '../sim/map.ts';
import {cornerHeight} from './heights.ts';

/** The most a building is raised over the mean of its ground, in
 * tiles. A corner shared with a mountain next door would else lift it clear. */
const MOST_LIFT = 0.3;

/**
 * The height of a building's floor. The yards are flat and low, and the ground
 * would come up through them, so it is raised to the highest corner (up to
 * MOST_LIFT) and its footing fills the low side. A field is laid on the ground
 * wherever it lies (tools/art/lib/field.ts), so it takes the mean: raised, its
 * shed would stand in the air.
 */
export function floorUnder(map: MapView, f: Footprint, field = false): number {
  let sum = 0;
  let n = 0;
  let high = -Infinity;
  forEachFootprintTile(f, (x, y) => {
    for (const [cx, cy] of [
      [x, y],
      [x + 1, y],
      [x, y + 1],
      [x + 1, y + 1],
    ] as const) {
      const h = cornerHeight(map, cx, cy);
      sum += h;
      high = Math.max(high, h);
      n++;
    }
  });
  const mean = sum / n;
  return field ? mean : Math.min(high, mean + MOST_LIFT);
}
