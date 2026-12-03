/**
 * Wind in the grass and the trees. The tussocks and the tree crowns bend
 * downwind a little and spring back as gusts roll over the land, east with
 * the smoke's lean and the clouds (cloudShade.ts), so that a field moves
 * together in waves rather than each blade on its own. A light flutter on
 * top keeps a still day from looking frozen.
 *
 * Done in the vertex shader of the instanced cards: a few sums a vertex and
 * no texture. The bend grows with the square of the height over the ground,
 * so roots and trunks' feet stay put. It runs on the game's clock: a paused
 * game stands still.
 */
import type * as THREE from 'three';

/** Where the wind blows to, on the map (x, z): east, a little south. */
const TO = [0.95, 0.31] as const;

export const windUniforms = {
  /** The game's time, seconds. */
  uWindTime: {value: 0},
};

/** Set the wind to the game's time, in seconds. */
export function setWindTime(seconds: number): void {
  // Kept small, so that the shader's sums keep their precision; the jump
  // once in nearly three hours is a blink.
  windUniforms.uWindTime.value = seconds % 10000;
}

/** How far a point `h` over the ground at map point `p` is pushed, on the
 * map, in tiles. `bend` is the push at a height of 1 tile in a full gust. */
const WIND_GLSL = `
uniform float uWindTime;
vec2 windPush(vec2 p, float h, float bend) {
  vec2 to = vec2(${TO[0]}, ${TO[1]});
  // Gusts: long waves rolling downwind, crossed by a slower one so that
  // they come and go and are never a regular swell.
  float roll = dot(p, to) * 0.21 - uWindTime * 1.35;
  float gust = 0.5 + 0.5 * sin(roll) * (0.6 + 0.4 * sin(roll * 0.37 + dot(p, vec2(-to.y, to.x)) * 0.09));
  // A quick flutter, each plant on its own.
  float flutter = sin(uWindTime * 4.3 + p.x * 3.1 + p.y * 2.3);
  float push = bend * h * h;
  return to * push * (0.25 + gust) + vec2(-to.y, to.x) * push * 0.18 * flutter;
}`;

export interface Sway {
  /** The push at a height of 1 tile in a full gust, in tiles. */
  bend: number;
  /** The height, in tiles, over which the bend is counted from the model's
   * foot; above it, it grows no more. */
  top: number;
  /** A key for three's program cache. */
  key: string;
}

/**
 * Make an instanced material's models bend in the wind. Runs after whatever
 * the material already does to its shader, and before what is done to it
 * after (the fog). Not instanced, a model stands still.
 */
export function swaying<M extends THREE.Material>(material: M, sway: Sway): M {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, windUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${WIND_GLSL}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  mat3 turn = mat3(instanceMatrix);
  float h = min((turn * transformed).y, ${sway.top.toFixed(3)});
  vec2 foot = (modelMatrix * instanceMatrix[3]).xz;
  vec2 push = windPush(foot, max(h, 0.0), ${sway.bend.toFixed(4)});
  // Back into the model's own frame: turned and evenly scaled.
  transformed += transpose(turn) * vec3(push.x, 0.0, push.y) / dot(turn[1], turn[1]);
}
#endif`,
      );
  };
  material.customProgramCacheKey = () => `${key()}|wind-${sway.key}`;
  return material;
}
