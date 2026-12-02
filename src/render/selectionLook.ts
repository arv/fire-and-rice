/**
 * The one look every "this is picked out" mark shares: units' rings, a
 * selected or hovered building's footprint, the reach laid on the ground.
 * A band of light with no hard edge, a faint halo outside it and a pool of
 * light inside, that swells in and out on a slow beat. The ring for a unit
 * is a texture, computed here; the ground paint for a building is a shader
 * (reachLayer.ts) that draws the same band round a rounded rectangle.
 *
 * The beat runs on the wall clock, not the game's: a selection is how a
 * paused game is given orders, and a mark that froze would look like one
 * that had let go. The map's own animations stand still; this does not.
 */
import * as THREE from 'three';
import {clamp} from '../shared/math.ts';

/** One revolution of a unit's ring, and one swell, in milliseconds. */
const SPIN_MS = 11000;
const PULSE_MS = 1700;
/** How far a unit's ring swells either side of its size. */
export const RING_SWELL = 0.045;

/** Shared by every material that breathes: `pulse` is a sine, -1 to 1, and
 * `spin` an angle in radians. Set once a frame by the view. */
export const LOOK_CLOCK = {
  pulse: {value: 0},
  spin: {value: 0},
};

export function tickLook(nowMs: number): void {
  LOOK_CLOCK.pulse.value = Math.sin((nowMs / PULSE_MS) * Math.PI * 2);
  LOOK_CLOCK.spin.value = ((nowMs / SPIN_MS) * Math.PI * 2) % (Math.PI * 2);
}

/** 256 across, with mipmaps: at 128 the texel grid showed at the closest
 * zoom as a stair along the band, and minifying without mipmaps shimmered
 * from far off. */
const SIZE = 256;
/** Where the band sits: 0 at the centre, 1 at the quad's inscribed edge. */
const RADIUS = 0.6;
/** The solid core either side of the band's centre line, and how far it
 * blurs beyond that. Thin and soft: a ring that stands beside the person
 * rather than over him. */
const BAND_HALF = 0.02;
const SOFTNESS = 0.055;
/** The edge is only slightly uneven, like a brush stroke: a few slow lobes
 * of different counts, far too shallow and wide to make a tooth. They are
 * all the eye has to see a turning ring move. */
const LOBES: readonly (readonly [
  count: number,
  depth: number,
  phase: number,
])[] = [
  [3, 0.014, 0.6],
  [5, 0.009, 2.1],
  [8, 0.004, 4.0],
];
const HALO = 0.22;
const HALO_SOFTNESS = 0.18;
const FILL = 0.1;
const FEATHER = 0.3;

/** The ring's quad, in tiles across. */
export const RING_SIZE = 1.4;

/** The ring as an alpha mask in white, tinted by the material. Computed,
 * not drawn: the render tests import this under node, with no canvas. */
export function makeRingTexture(): THREE.DataTexture {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const dx = (x + 0.5) / SIZE - 0.5;
      const dy = (y + 0.5) / SIZE - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2;
      const angle = Math.atan2(dy, dx);
      let at = RADIUS;
      for (const [count, depth, phase] of LOBES) {
        at += depth * Math.cos(angle * count + phase);
      }
      const d = Math.max(0, Math.abs(r - at) - BAND_HALF) / SOFTNESS;
      const band = Math.exp(-d * d);
      const h = (r - RADIUS) / HALO_SOFTNESS;
      const halo = HALO * Math.exp(-h * h);
      const q = clamp(r / RADIUS, 0, 1);
      const fill = FILL * (1 - q * q) ** 1.5;
      const e = clamp((1 - r) / FEATHER, 0, 1);
      const a = Math.min(1, band + halo + fill) * e * e * (3 - 2 * e);
      const i = (y * SIZE + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  return tex;
}
