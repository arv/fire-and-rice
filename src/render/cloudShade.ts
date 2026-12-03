/**
 * Cloud shadows: soft, slow patches where a cloud passes in front of the sun
 * and takes some of its light, drifting over the land with the wind. Without
 * them the sun lights every field in view the same, and the picture reads as
 * a lit tabletop.
 *
 * Only the sun's light is taken: the sky's still fills the shade, so a field
 * under a cloud goes cooler and softer, not black, and what stands in a
 * building's shadow is not dimmed twice. Every material the fog dims reads it
 * (fog.ts, `fogged`), so the ground, buildings, trees and people under one
 * cloud all darken together.
 *
 * The clouds are one small picture of soft noise, read twice at two sizes
 * drifting at two speeds and multiplied, so that their shapes change as they
 * go. They move on the game's clock: a paused game stands still.
 *
 * It depends on the text of three's shader chunk (checked with 0.185.1), which
 * its test holds it to.
 */
import * as THREE from 'three';
import {hash2} from '../shared/math.ts';

/** The picture's side, in texels. It tiles. */
const SIDE = 128;
/** Lattice cells across the picture for its first octave. */
const CELLS = 4;

/** How many tiles of land one picture covers, for the big and small read. */
export const CLOUD_TILES = 64;
const SMALL_TILES = 27;
/** Tiles a second the clouds drift, with the smoke's lean (east) and a
 * little south. The small read goes faster, and a little across. */
const DRIFT: readonly [number, number] = [0.55, 0.18];
const SMALL_DRIFT: readonly [number, number] = [0.8, -0.1];

/** The most of the sun a cloud takes, 0..1: the shade stays open. */
export const CLOUD_DEPTH = 0.42;

/** Tileable value noise with a few octaves, 0..1. */
function cloudPicture(): Uint8Array {
  const out = new Uint8Array(SIDE * SIDE);
  const octave = (
    x: number,
    y: number,
    cells: number,
    seed: number,
  ): number => {
    const fx = (x / SIDE) * cells;
    const fy = (y / SIDE) * cells;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const h = (cx: number, cy: number): number =>
      hash2(seed + (cx % cells) * 149, seed * 7 + (cy % cells) * 331);
    const a = h(x0, y0);
    const b = h(x0 + 1, y0);
    const c = h(x0, y0 + 1);
    const d = h(x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const v =
        octave(x, y, CELLS, 11) * 0.55 +
        octave(x, y, CELLS * 2, 23) * 0.28 +
        octave(x, y, CELLS * 4, 37) * 0.17;
      out[y * SIDE + x] = Math.round(v * 255);
    }
  }
  return out;
}

function cloudTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    cloudPicture(),
    SIDE,
    SIDE,
    THREE.RedFormat,
    THREE.UnsignedByteType,
  );
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Shared by every material that reads the clouds. */
export const cloudUniforms = {
  uCloudMap: {value: cloudTexture()},
  /** Where each read stands now, in picture units: xy big, zw small. */
  uCloudShift: {value: new THREE.Vector4()},
  /** How much of the sun a cloud takes now, 0 for none. */
  uCloudDepth: {value: CLOUD_DEPTH},
};

/** Move the clouds to the game's time, in seconds. */
export function setCloudTime(seconds: number): void {
  // Wrapped, so that a long game keeps its precision in the shader.
  const w = (v: number): number => v - Math.floor(v);
  cloudUniforms.uCloudShift.value.set(
    w((seconds * DRIFT[0]) / CLOUD_TILES),
    w((seconds * DRIFT[1]) / CLOUD_TILES),
    w((seconds * SMALL_DRIFT[0]) / SMALL_TILES),
    w((seconds * SMALL_DRIFT[1]) / SMALL_TILES),
  );
}

/** How much sun gets through at a point on the map, 0..1: the GLSL. */
const CLOUD_GLSL = `
uniform sampler2D uCloudMap;
uniform vec4 uCloudShift;
uniform float uCloudDepth;
float cloudSun(vec2 at) {
  float big = texture2D(uCloudMap, at / ${CLOUD_TILES.toFixed(1)} - uCloudShift.xy).r;
  float small = texture2D(uCloudMap, at / ${SMALL_TILES.toFixed(1)} - uCloudShift.zw + 0.37).r;
  // Most of the sky stays clear (about a quarter of the land lies under
  // cloud), the clouds' edges soft.
  float cover = smoothstep(0.6, 0.68, big * 0.7 + small * 0.45);
  return 1.0 - uCloudDepth * cover;
}`;

const SUN_LINE = 'getDirectionalLightInfo( directionalLight, directLight );';
const LIGHTS = '#include <lights_fragment_begin>';

/**
 * A fragment shader, its includes not yet put in, made to dim the sun under
 * the clouds. `at` names a vec2 of the point's map position (x, z) that the
 * shader has. A shader with no sun is left alone.
 */
export function cloudShaded(source: string, at: string): string {
  let out = source.includes(LIGHTS)
    ? source.replace(LIGHTS, THREE.ShaderChunk.lights_fragment_begin)
    : source;
  if (!out.includes(SUN_LINE)) return source;
  out = out.replace(
    SUN_LINE,
    `${SUN_LINE}\n\t\tdirectLight.color *= cloudSun(${at});`,
  );
  return out.replace('#include <common>', `#include <common>\n${CLOUD_GLSL}`);
}
