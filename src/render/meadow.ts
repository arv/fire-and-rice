/**
 * Where the meadow's colours fall, brought over from the `japan` branch: deep
 * damp green in one broad patch, olive in the next, sun-dried gold in a
 * third, and here and there a patch the turf has worn through to earth. The
 * ground's shader reads these from a picture laid over the map
 * (meadowTexture), so the patches have no tile edges, and the standing grass
 * asks the same functions, so a clump is the colour of the turf it grows from.
 * Looks only: nothing here is a terrain type.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {inPlayArea} from '../sim/map.ts';
import {vnoise} from './noise.ts';
import {MEADOW_SHARE, grassGold, grassLush, grassOlive} from './palette.ts';

const LUSH = new THREE.Color(grassLush);
const OLIVE = new THREE.Color(grassOlive);
const GOLD = new THREE.Color(grassGold);

/** 0 is deep and damp, 1 sun-dried. */
export function meadowAt(x: number, z: number): number {
  return (
    vnoise(51, x, z, 9) * 0.5 +
    vnoise(53, x, z, 3.4) * 0.34 +
    vnoise(57, x, z, 1.2) * 0.16
  );
}

export function meadowColour(m: number, out: THREE.Color): THREE.Color {
  // Spread about the middle: noise alone keeps most ground near it.
  const t = Math.min(1, Math.max(0, (m - 0.5) * 1.6 + 0.44));
  return t < 0.52
    ? out.copy(LUSH).lerp(OLIVE, t / 0.52)
    : out.copy(OLIVE).lerp(GOLD, (t - 0.52) / 0.48);
}

/** How much a patch of the meadow has worn through to earth, 0..1. */
export function soilAt(x: number, z: number): number {
  const n =
    vnoise(61, x, z, 8.5) * 0.58 +
    vnoise(63, x, z, 3.1) * 0.29 +
    vnoise(67, x, z, 1.3) * 0.13;
  const t = Math.min(1, Math.max(0, (n - 0.58) / 0.14));
  return t * t * (3 - 2 * t);
}

/**
 * How worn to earth the meadow is at a point, counting only the grounds that
 * may wear: the lookup of the ground is warped by noise, so that where one
 * ground gives way to the next the edge wanders instead of following the
 * tiles.
 */
export function soilShare(map: MapSnapshot, x: number, z: number): number {
  if (!inPlayArea(map, x, z)) return 0;
  const wx = x + (vnoise(41, x, z, 2.1) - 0.5) * 1.6;
  const wz = z + (vnoise(43, x, z, 2.1) - 0.5) * 1.6;
  const tx = Math.min(map.size - 1, Math.max(0, Math.floor(wx)));
  const tz = Math.min(map.size - 1, Math.max(0, Math.floor(wz)));
  const may = MEADOW_SHARE[map.terrain[tz * map.size + tx]!]?.[1] ?? 0;
  return may === 0 ? 0 : soilAt(x, z) * may;
}

/** Texels along a tile's side in the meadow's picture. */
const TEXELS = 4;
/** The picture holds each colour as a share of the olive, over this. */
export const MEADOW_RANGE = 3;

/**
 * The meadow as a picture over the whole map: red, green and blue are the
 * turf's colour as a share of the olive meadow (over MEADOW_RANGE), alpha is
 * how worn to earth it is. The ground's own colour is olive, so the picture
 * multiplies it into the patches.
 */
export function meadowTexture(map: MapSnapshot): THREE.DataTexture {
  const mapSize = map.size;
  const side = mapSize * TEXELS;
  const pixels = new Uint8Array(side * side * 4);
  const colour = new THREE.Color();
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const x = (i + 0.5) / TEXELS;
      const z = (j + 0.5) / TEXELS;
      meadowColour(meadowAt(x, z), colour);
      const at = (j * side + i) * 4;
      pixels[at] = share(colour.r / OLIVE.r);
      pixels[at + 1] = share(colour.g / OLIVE.g);
      pixels[at + 2] = share(colour.b / OLIVE.b);
      pixels[at + 3] = Math.round(soilShare(map, x, z) * 255);
    }
  }
  const texture = new THREE.DataTexture(pixels, side, side, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function share(ratio: number): number {
  return Math.round(Math.min(1, ratio / MEADOW_RANGE) * 255);
}
