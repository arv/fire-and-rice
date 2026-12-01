/**
 * The paving on a road, as the `main` branch painted it: irregular
 * flagstones in courses, set in dark mortar, each its own shade, lit along
 * the top edge and shaded along the bottom. It wraps, and is laid by map
 * position, so the courses run on from tile to tile.
 */
import * as THREE from 'three';
import {Painting, random, rgb, type RGB} from './paintKit.ts';
import {STONE_ROAD} from './palette.ts';

/** Tiles one repeat of the painting covers. */
export const COBBLE_SPAN = 1.6;
const PIXELS = 512;
/** Courses of stone in one repeat: twice the `main` branch's, so each stone
 * is half its size, to suit people drawn to a true scale. */
const COURSES = 16;

/** The paving stone's color, `tone` times as light. */
function stoneTone(tone: number): RGB {
  const hex = new THREE.Color(STONE_ROAD).multiplyScalar(tone).getHex();
  return rgb(hex);
}

function paintCobbles(): Painting {
  const next = random(0xc0bb1e);
  const art = new Painting(PIXELS, {base: stoneTone(0.52), wraps: true});
  const cell = PIXELS / COURSES;
  const gap = cell * 0.09;
  const white = rgb(0xffffff);
  const black = rgb(0x000000);
  for (let course = 0; course < COURSES; course++) {
    // Every other course starts half a stone over, and all drift a little.
    const offset = (course % 2 ? cell * 0.5 : 0) + (next() - 0.5) * cell * 0.2;
    const lengths: number[] = [];
    let laid = 0;
    while (laid < PIXELS) {
      const long = cell * (0.62 + next() * 0.7);
      lengths.push(long);
      laid += long;
    }
    // Fitted to one repeat exactly, so no two stones lie over each other.
    let x = offset;
    for (const length of lengths) {
      const long = (length * PIXELS) / laid;
      // Row 0 is the bottom of a painting.
      const y = course * cell + gap;
      const w = long - gap * 2;
      const h = cell - gap * 2;
      const corner = cell * 0.13;
      art.slab(x + gap, y, w, h, corner, stoneTone(0.86 + next() * 0.3));
      art.slab(
        x + gap + corner,
        y + h - 1.6,
        w - corner * 2,
        1.6,
        0.8,
        white,
        0.16,
      );
      art.slab(x + gap + corner, y, w - corner * 2, 1.6, 0.8, black, 0.22);
      x += long;
    }
  }
  // Grit and wear, so the stones are not glassy.
  for (let i = 0; i < 10400; i++) {
    const light = next() < 0.4;
    const r = 0.6 + next() * 0.7;
    art.disc(
      next() * PIXELS,
      next() * PIXELS,
      r,
      r,
      light ? white : black,
      light ? 0.07 : 0.09,
    );
  }
  return art;
}

let cobbles: THREE.DataTexture | null = null;

export const cobbleTexture = (): THREE.DataTexture =>
  (cobbles ??= paintCobbles().texture());
