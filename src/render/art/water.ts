/**
 * Water that moves: the pack's water is an Unreal material that did not come
 * through the export, so this one is code. It takes the ground's sheet and
 * its colours (fresh and salt), and reads how deep each spot is from a
 * picture of the ground's corner heights: darker and clearer in the shallows,
 * thinning to nothing at the bank under a broken line of foam, with slow
 * ripples that catch the light and bend the reflection of what stands over
 * them (reflection.ts).
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../../protocol/messages.ts';
import {fogged, type Fog} from '../fog.ts';
import {cornerHeight, FORD_SEEN, WATER_SURFACE} from '../heights.ts';
import {reflectionUniforms} from '../reflection.ts';
import {SKY_MIRROR, skyUniforms} from '../sky/sky.ts';

const VERTEX_PARS = /* glsl */ `
varying vec2 vWaterAt;`;

const FRAGMENT_PARS = /* glsl */ `
uniform float uWinter;
uniform sampler2D uBed;
uniform float uCorners;
uniform float uTime;
uniform sampler2D uMirror;
uniform mat4 uMirrorAt;
uniform float uMirrorShare;
varying vec2 vWaterAt;
// What stands over the water, as mirrored here.
vec4 mirrored;
${SKY_MIRROR}
float wHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x),
    mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

const COLOUR = /* glsl */ `
// How much of it is open water, to be a mirror, and how that is tilted.
float open;
vec2 tilt;
{
  vec2 at = vWaterAt;
  float bed = texture2D(uBed, (at + 0.5) / uCorners).r;
  float depth = ${WATER_SURFACE.toFixed(4)} - bed;
  // Slow noise for the swell, and finer noise, drawn out east to west, whose
  // peaks are the glints on the ripples.
  float swell = wNoise(at * 0.22 + vec2(uTime * 0.03, 0.0));
  float a = wNoise(at * vec2(2.4, 5.2) + vec2(uTime * 0.41, uTime * 0.27));
  float b = wNoise(at * vec2(3.3, 6.4) - vec2(uTime * 0.33, -uTime * 0.37));
  float glint = smoothstep(0.66, 0.9, (a + b) * 0.5) * smoothstep(0.25, 0.8, swell);
  // The sheet ends along the tiles' edges, where the bed lies about 0.16
  // under it: there it thins to nothing along a wandering line, so the bank
  // shows no corners.
  // Still under ice: the bank's line does not lap.
  float lap = sin(uTime * 1.4 + (a + swell) * 4.0) * 0.008 * (1.0 - uWinter);
  float still = depth + (wNoise(at * 2.2) - 0.5) * 0.11;
  float edge = still + ((b - 0.5) * 0.03 + lap) * (1.0 - uWinter);
  float shallow = 1.0 - smoothstep(0.18, 0.46, edge);
  open = 1.0 - 0.7 * shallow;
  tilt = (vec2(a, b) - 0.5) * mix(0.16, 0.05, uWinter);
  diffuseColor.rgb *= 0.9 + 0.2 * swell + (a - 0.5) * 0.08;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.06, 0.15, 0.12), shallow * 0.5);
  diffuseColor.rgb += vec3(0.05, 0.085, 0.095) * glint * (1.0 - shallow);
  // A thin line of foam that comes and goes along the bank.
  float foam = smoothstep(0.115, 0.14, edge) * (1.0 - smoothstep(0.14, 0.175, edge));
  foam *= smoothstep(0.48, 0.78, wNoise(at * 1.7 + uTime * 0.07));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17, 0.27, 0.25), foam * 0.7);
  diffuseColor.a = mix(diffuseColor.a, 0.66, shallow);
  diffuseColor.a = mix(diffuseColor.a, 0.85, foam);
  // Winter: dark, calm and blue-grey, with a rim of ice along the bank.
  if (uWinter > 0.001) {
    vec3 cold = vec3(0.025, 0.05, 0.07) * (0.85 + 0.3 * swell) + vec3(0.02, 0.03, 0.035) * glint;
    diffuseColor.rgb = mix(diffuseColor.rgb, cold, uWinter * 0.85);
    diffuseColor.a = mix(diffuseColor.a, max(diffuseColor.a, 0.9), uWinter * (1.0 - shallow));
    // A sheet of ice out from the bank, its open edge a clean, wandering
    // line that does not move: snow-dusted and pale by the bank, clearer
    // and greyer out toward its edge, which is darker where it is broken.
    float iceEdge = still + (wNoise(at * 0.7) - 0.5) * 0.08;
    float ice = 1.0 - smoothstep(0.25, 0.28, iceEdge);
    vec3 rim = mix(vec3(0.3, 0.41, 0.48), vec3(0.7, 0.78, 0.84), smoothstep(0.22, 0.1, iceEdge));
    rim *= 1.0 - 0.3 * smoothstep(0.2, 0.26, iceEdge);
    diffuseColor.rgb = mix(diffuseColor.rgb, rim, ice * uWinter * 0.92);
    diffuseColor.a = mix(diffuseColor.a, 0.95, ice * uWinter);
    open *= 1.0 - ice * uWinter;
  }
  diffuseColor.a *= smoothstep(0.06, 0.16, edge);
}`;

/** The sky in the water, more as it is looked across, but for where something
 * stands before it. */
const REFLECT = /* glsl */ `
vec3 at = vec3(vWaterAt.x, ${WATER_SURFACE.toFixed(4)}, vWaterAt.y);
mirrored = vec4(0.0);
if (uMirrorShare > 0.0) {
  vec4 place = uMirrorAt * vec4(at + 0.5 * vec3(tilt.x, 0.0, tilt.y), 1.0);
  mirrored = texture2D(uMirror, place.xy / place.w) * uMirrorShare;
}
#if NUM_HEMI_LIGHTS > 0
{
  vec3 up = normalize(vec3(tilt.x, 1.0, tilt.y));
  float across = 1.0 - max(dot(normalize(cameraPosition - at), up), 0.0);
  float share = (0.1 + 0.7 * across * across * across) * open;
  vec3 sky = mirroredSky(at, up) * hemisphereLights[0].skyColor * 0.6;
  outgoingLight = mix(outgoingLight, sky, share * (1.0 - mirrored.a));
}
#endif`;

/** And what stands before it, which is a graded picture already: never so
 * much that the water's own colour is lost. */
const REFLECT_THINGS = /* glsl */ `
{
  float across = 1.0 - normalize(cameraPosition - at).y;
  mirrored *= open * mix(0.3, 0.85, smoothstep(0.1, 0.9, across));
  gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - mirrored.a) + mirrored.rgb;
}`;

/** How far the water has turned to winter's, 0..1, shared by every view
 * (matchView.ts sets it with the light). */
export const waterWinter = {value: 0};

export class Water {
  readonly material: THREE.MeshLambertMaterial;
  #map: MapSnapshot;
  #bed: THREE.DataTexture;
  #heights: Uint16Array;
  #time = {value: 0};

  constructor(map: MapSnapshot, fog: Fog) {
    this.#map = map;
    const corners = map.size + 1;
    this.#heights = new Uint16Array(corners * corners);
    this.#bed = new THREE.DataTexture(
      this.#heights,
      corners,
      corners,
      THREE.RedFormat,
      THREE.HalfFloatType,
    );
    this.#bed.magFilter = THREE.LinearFilter;
    this.#bed.minFilter = THREE.LinearFilter;
    this.#bed.unpackAlignment = 2;
    this.sound();
    this.material = new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.84,
    });
    this.material.onBeforeCompile = shader => {
      shader.uniforms['uBed'] = {value: this.#bed};
      shader.uniforms['uCorners'] = {value: corners};
      shader.uniforms['uTime'] = this.#time;
      shader.uniforms['uWinter'] = waterWinter;
      Object.assign(shader.uniforms, reflectionUniforms, skyUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
vWaterAt = (modelMatrix * vec4(transformed, 1.0)).xz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${FRAGMENT_PARS}`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>${COLOUR}`,
        )
        .replace(
          '#include <opaque_fragment>',
          `${REFLECT}\n#include <opaque_fragment>`,
        );
    };
    this.material.customProgramCacheKey = () => 'landscape-water';
    // After the water's own shader is in: the fog goes over it.
    fogged(this.material, fog, REFLECT_THINGS);
  }

  /** Take the bed's shape again, after the ground has changed. */
  sound(): void {
    const corners = this.#map.size + 1;
    for (let y = 0; y < corners; y++) {
      for (let x = 0; x < corners; x++) {
        this.#heights[y * corners + x] = THREE.DataUtils.toHalfFloat(
          cornerHeight(this.#map, x, y, FORD_SEEN),
        );
      }
    }
    this.#bed.needsUpdate = true;
  }

  frame(nowMs: number): void {
    // Kept small, so that the noise stays sharp however long the page runs.
    this.#time.value = (nowMs / 1000) % 3600;
  }

  dispose(): void {
    this.material.dispose();
    this.#bed.dispose();
  }
}
