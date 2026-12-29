/**
 * Shafts of sunlight: beams through the breaks round a cloud's edge, seen in
 * the air over the land as well as on it.
 *
 * There is no pass of its own, and so no picture of the scene's depth to
 * keep. Each fragment the fog dims (fog.ts, `fogged`) adds the light the air
 * scatters between it and the camera, through a layer of haze over the land.
 * Whatever stands in a beam therefore hides just the part behind it.
 *
 * The clouds are a flat picture (cloudShade.ts) thrown along the sun, so a
 * line of sight crosses it in a straight line. At a few steps along that
 * line, a finer read of the same picture says where the breaks are, and the
 * clouds themselves whether the light there is near an edge and out of the
 * shade. Air far from any cloud is lit all through and has no beams to show:
 * its even veil is the haze's to draw.
 */
import * as THREE from 'three';
import {CLOUD_TILES} from './cloudShade.ts';

/** How high over the land the haze reaches, in tiles. */
const TOP = 10;
const STEPS = 12;
/** How many times finer than the clouds the breaks are. Whole, so that they
 * do not jump when the clouds' drift wraps. */
const FINER = 6;

/** The share of the sun a tile of hazy air scatters to the camera. */
export const SHAFT_DENSITY = 0.0065;

/** Shared by every material the shafts are drawn over. */
export const shaftUniforms = {
  /** The sunlight in the air, by channel; black for no shafts. */
  uShaftLight: {value: new THREE.Color(0, 0, 0)},
  /** How far toward the sun, on the map (x, z), for each tile of height. */
  uSunSlope: {value: new THREE.Vector2()},
  uShaftDensity: {value: SHAFT_DENSITY},
};

const WHITE = new THREE.Color(1, 1, 1);

/** Light the shafts as the sun now shines, `toSun` pointing at it. Rain's
 * `gloom`, 0..1, puts them out well before the sun itself is dimmest. */
export function setShafts(
  sun: THREE.DirectionalLight,
  toSun: THREE.Vector3,
  gloom: number,
): void {
  shaftUniforms.uSunSlope.value.set(toSun.x, toSun.z).divideScalar(toSun.y);
  // Paler than the sun: in its own gold they look like dust.
  shaftUniforms.uShaftLight.value
    .copy(sun.color)
    .lerp(WHITE, 0.5)
    .multiplyScalar(sun.intensity * Math.max(0, 1 - 1.5 * gloom));
}

/** `sunFoot` is where on the level map the sunlight through a point lands;
 * `sunShafts` is the light the air adds between a point and the camera. It
 * needs `CLOUD_GLSL` before it. */
export const SHAFT_GLSL = /* glsl */ `
uniform vec3 uShaftLight;
uniform vec2 uSunSlope;
uniform float uShaftDensity;
vec2 sunFoot(vec3 at) {
  return at.xz - uSunSlope * at.y;
}
vec3 sunShafts(vec3 at) {
  if (uShaftDensity * uShaftLight.r <= 0.0) return vec3(0.0);
  vec3 ray = cameraPosition - at;
  ray *= clamp((${TOP.toFixed(1)} - at.y) / max(ray.y, 0.01), 0.0, 1.0);
  vec2 foot = sunFoot(at);
  vec2 along = sunFoot(at + ray) - foot;
  // Each pixel starts a little further on. The breaks are narrower than a step
  // is long, so even steps draw a beam as a row of scallops, not a streak.
  float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float lit = 0.0;
  for (int i = 0; i < ${STEPS}; i++) {
    float t = (float(i) + start) / ${STEPS.toFixed(1)};
    vec2 lands = foot + along * t;
    float gap = smoothstep(0.6, 0.74, texture2D(uCloudMap, lands * ${(FINER / CLOUD_TILES).toFixed(5)} - uCloudShift.xy * ${FINER.toFixed(1)}).r);
    // The clouds take two more reads: only where there is a break.
    if (gap <= 0.0) continue;
    // Near a cloud's edge, and out of its shade.
    float cloud = cloudThick(lands);
    float edge = smoothstep(0.46, 0.56, cloud) * (1.0 - cloudCover(cloud));
    // The haze thins out toward its top.
    float high = clamp((at.y + ray.y * t) / ${TOP.toFixed(1)}, 0.0, 1.0);
    lit += gap * edge * (1.0 - high * high);
  }
  return uShaftLight * (uShaftDensity * length(ray) * lit / ${STEPS.toFixed(1)});
}`;
