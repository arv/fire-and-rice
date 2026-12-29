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
 * line of sight crosses it in a straight line. Where that line runs near a
 * cloud's edge, a finer read of the same picture says where the breaks are,
 * at a few steps along it. Deep under a cloud and far from any, the steps are
 * skipped: air that is lit all through has no beams to show, and its even
 * veil is the haze's to draw.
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
  float strength = uShaftDensity * uShaftLight.r;
  vec3 ray = cameraPosition - at;
  ray *= clamp((${TOP.toFixed(1)} - at.y) / max(ray.y, 0.01), 0.0, 1.0);
  vec2 foot = sunFoot(at);
  vec2 along = sunFoot(at + ray) - foot;
  float cloud = cloudThick(foot + along * 0.4);
  // Gone under a cloud, as judged at one point of the line, a little below its
  // middle: the rest of it may still cross the shade. Judging each step
  // would take two more reads a step.
  float edge = smoothstep(0.46, 0.56, cloud) * (1.0 - cloudCover(cloud));
  if (strength * edge <= 0.0) return vec3(0.0);
  // Each pixel starts a little further on. The breaks are narrower than a step
  // is long, so even steps draw a beam as a row of scallops, not a streak.
  float start = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float lit = 0.0;
  for (int i = 0; i < ${STEPS}; i++) {
    float t = (float(i) + start) / ${STEPS.toFixed(1)};
    float gap = texture2D(uCloudMap, (foot + along * t) * ${(FINER / CLOUD_TILES).toFixed(5)} - uCloudShift.xy * ${FINER.toFixed(1)}).r;
    // The haze thins out toward its top.
    float high = clamp((at.y + ray.y * t) / ${TOP.toFixed(1)}, 0.0, 1.0);
    lit += smoothstep(0.6, 0.74, gap) * (1.0 - high * high);
  }
  return uShaftLight * (uShaftDensity * edge * length(ray) * lit / ${STEPS.toFixed(1)});
}`;
