/**
 * The noise that roughs the paths up in the ground's paint (groundTexture.ts):
 * value noise that wraps, each channel at its own grain. Mip levels average it
 * toward the middle, so that from far off a ragged edge settles into a soft
 * one instead of sparkling.
 */
import * as THREE from 'three';
import {hash2} from '../shared/math.ts';

const PIXELS = 256;
/** Tiles one repeat covers. */
export const WEAR_SPAN = 6;

/** Lattice steps across one repeat, coarse then fine, of each channel. */
const OCTAVES = [
  // Red: clumps, as big as a tuft or a bite out of an edge.
  [16, 31],
  // Green: broad stretches, for the color of the dirt.
  [5, 11],
  // Blue: fine crumbs.
  [48, 87],
] as const;

/** Value noise with `cells` steps to the repeat, at (u, v) in 0..1. */
function wrapped(seed: number, cells: number, u: number, v: number): number {
  const x = u * cells;
  const y = v * cells;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = x - x0;
  const ty = y - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const at = (cx: number, cy: number): number =>
    hash2(seed + (cx % cells) * 149, seed * 11 + (cy % cells) * 331);
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function paint(): THREE.DataTexture {
  const pixels = new Uint8Array(PIXELS * PIXELS * 4);
  for (let y = 0; y < PIXELS; y++) {
    for (let x = 0; x < PIXELS; x++) {
      const at = (y * PIXELS + x) * 4;
      OCTAVES.forEach(([coarse, fine], channel) => {
        const value =
          wrapped(101 + channel, coarse, x / PIXELS, y / PIXELS) * 0.65 +
          wrapped(201 + channel, fine, x / PIXELS, y / PIXELS) * 0.35;
        // Spread out again: sums of noise huddle round the middle.
        const spread = (value - 0.5) * 1.6 + 0.5;
        pixels[at + channel] = Math.round(
          Math.min(1, Math.max(0, spread)) * 255,
        );
      });
      pixels[at + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, PIXELS, PIXELS);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

let noise: THREE.DataTexture | null = null;

export const wearTexture = (): THREE.DataTexture => (noise ??= paint());

/**
 * Where snow goes first as it thaws, in a shader that has this noise: about
 * -1 where it lies longest to 1 where it goes first, in soft banks several
 * tiles across. The ground (groundTexture.ts) and the grass that stands in it
 * (grassField.ts) both read it, so that a tuft is snowed in only where the
 * ground is. It is made of smooth noise alone: the painted soil would draw its
 * cracks and stones on the snow's edge. `snowCover` is how far the snow
 * reaches for `uSnow` of it, against the same numbers.
 */
export const SNOW_BANKS = /* glsl */ `
float snowBanks( sampler2D wear, vec2 at ) {
  vec2 a = mat2( 0.927, -0.375, 0.375, 0.927 ) * at / 47.0;
  vec2 b = mat2( 0.588, 0.809, -0.809, 0.588 ) * at / 21.0;
  return ( textureLod( wear, a, 0.0 ).g - 0.5 ) * 1.5
    + ( textureLod( wear, b, 0.0 ).g - 0.5 ) * 0.7;
}
float snowCover( float snow ) { return pow( snow, 0.65 ) * 2.4 - 1.2; }
`;
