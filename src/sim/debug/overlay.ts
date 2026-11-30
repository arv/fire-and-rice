/**
 * What the debug overlay shows. Task 1B fills it with travel times,
 * reservations and jams; the shell forwards it and the view draws it, so
 * adding to what is shown needs no change outside this directory. Plain
 * JSON: the server sends it too.
 */
import type {Owner} from '../ids/types.ts';
import type {World} from '../world.ts';

export interface DebugOverlay {
  lines: string[];
  /** Tiles to tint, with a strength of 0..1. */
  heat: {tile: number; value: number}[];
  /** Segments to draw, in tile coordinates. */
  arrows: {x0: number; y0: number; x1: number; y1: number}[];
}

/** With a `viewer`, only what that seat may know: a networked match asks
 * with one, so nothing of a rival's may go in then. */
export function debugOverlay(world: World, viewer?: Owner): DebugOverlay {
  let units = 0;
  for (const u of world.units.values()) {
    if (viewer === undefined || u.owner === viewer) units++;
  }
  return {
    lines: [`tick ${world.tick}, ${units} units`],
    heat: [],
    arrows: [],
  };
}
