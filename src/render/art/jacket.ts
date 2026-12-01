/**
 * A settler shows whose it is by the colour of its jacket. Every trade wears
 * the same body, whose jacket the pack's palette paints a dark navy; those
 * parts are handed to the owner's colour, and keep their folds.
 */
import * as THREE from 'three';
import {WHITE_LAYER} from './atlas.ts';

/** The jacket's middle shade, which becomes the owner's colour itself. */
const NAVY = '#303052';
/** How much bluer than red a texel of the jacket is at least, and the most
 * blue it has, of 255. Skin, trousers, belt and boots are none of them so. */
const BLUER = 1.35;
const DARK = 110;
/** A shade is drawn no lighter than this times the owner's colour. */
const LIGHTEST = 1.2;

/** A texel's red, green and blue, 0 to 255. */
export type Texel = readonly [number, number, number];

export function isJacket([r, , b]: Texel): boolean {
  return b > r * BLUER && b < DARK;
}

const scratch = new THREE.Color();

/** How light a colour looks, from its linear parts. */
function light([r, g, b]: Texel): number {
  scratch.setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  return 0.2126 * scratch.r + 0.7152 * scratch.g + 0.0722 * scratch.b;
}

function texelOf(colour: string): Texel {
  const n = Number.parseInt(colour.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

/**
 * Hand a body's jacket to its owner's colour, in a geometry as bake.ts makes
 * one, with the walkers' `tintMask`. `layer` is the atlas layer of the body's
 * palette, and `read` looks a place up in it. Returns how many vertices were
 * the jacket's.
 */
export function tintJacket(
  geometry: THREE.BufferGeometry,
  layer: number,
  read: (u: number, v: number) => Texel,
): number {
  const attribute = (name: string): THREE.BufferAttribute =>
    geometry.getAttribute(name) as THREE.BufferAttribute;
  const uv = attribute('aUv');
  const art = attribute('aArt');
  const colour = attribute('color');
  const mask = attribute('tintMask');
  const middle = light(texelOf(NAVY));
  let tinted = 0;
  for (let i = 0; i < art.count; i++) {
    if (Math.round(art.getX(i)) !== layer) continue;
    const texel = read(uv.getX(i), uv.getY(i));
    if (!isJacket(texel)) continue;
    const shade = Math.min(LIGHTEST, light(texel) / middle);
    colour.setXYZ(i, shade, shade, shade);
    art.setXYZ(i, WHITE_LAYER, 1, 0);
    mask.setX(i, 1);
    tinted++;
  }
  return tinted;
}

/** Reads a palette painted on a canvas, as the art library's characters have
 * theirs. A palette has few colours, so each place is read once. */
export function paletteReader(
  canvas: HTMLCanvasElement,
): (u: number, v: number) => Texel {
  const g = canvas.getContext('2d', {willReadFrequently: true})!;
  const seen = new Map<number, Texel>();
  const wrapped = (n: number, size: number): number =>
    Math.min(size - 1, Math.floor((((n % 1) + 1) % 1) * size));
  return (u, v) => {
    const x = wrapped(u, canvas.width);
    const y = wrapped(v, canvas.height);
    const key = y * canvas.width + x;
    let texel = seen.get(key);
    if (!texel) {
      const [r, green, b] = g.getImageData(x, y, 1, 1).data;
      texel = [r!, green!, b!];
      seen.set(key, texel);
    }
    return texel;
  };
}
