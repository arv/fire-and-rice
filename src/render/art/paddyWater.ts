/**
 * The water in the paddies: a sheet over each plot, drawn for every paddy in
 * view as one instanced mesh, and a second for the channels of those with a
 * weir.
 *
 * A paddy's water is shallow and still, and lies a hand over the ground as
 * the field does (tools/art/lib/field.ts). Seen from the game camera it is a
 * muddy olive where it is looked into, and a calm mirror of the sky where it
 * is looked across: slow clouds drift over it, softened where a breath of
 * wind ruffles it. Along the banks it thins into mud. Drained for the
 * harvest, a few puddles are left in the low places; in winter it freezes in
 * patches under a dusting of snow.
 *
 * Each instance's colour says how it stands: red, how much is ice; green, how
 * murky the water is; blue, how much of the plot it covers.
 */
import * as THREE from 'three';
import {
  PADDY_CHANNEL,
  PADDY_CHANNEL_WATER,
  PADDY_WATER,
  PADDY_WATER_RECTS,
} from '../../../tools/art/designs/buildings/ricePaddy.ts';
import type {Rect} from '../../../tools/art/recipes/types.ts';
import type {PaddyLook} from '../buildingModels.ts';
import {fogged, type Fog} from '../fog.ts';
import {groundHeightUniforms} from '../groundHeights.ts';
import {Instances} from '../instances.ts';
import {GROUND_AT} from './artMaterial.ts';

const VERTEX_PARS = /* glsl */ `
${GROUND_AT}
attribute vec4 aPlot;
varying vec4 vPlot;
varying vec3 vWorld;`;

/** Laid on the ground as the field is, then placed. */
const VERTEX = /* glsl */ `
vPlot = aPlot;
{
#ifdef USE_INSTANCING
  mat4 fitM = modelMatrix * instanceMatrix;
  vec4 fitW = fitM * vec4(transformed, 1.0);
  transformed.y += (groundAt(fitW.xz) - fitM[3].y) / length(fitM[1].xyz);
#endif
  vec4 at = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  at = instanceMatrix * at;
#endif
  vWorld = (modelMatrix * at).xyz;
}`;

const FRAGMENT_PARS = /* glsl */ `
uniform float uTime;
varying vec4 vPlot;
varying vec3 vWorld;
float pHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float pNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x),
    mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** Metres: the world is in tiles of four. */
vec2 pMetres() { return vWorld.xz * 4.0; }
/** A breath of wind over the water, coming and going: long, slow swells,
 * never a chop. */
float pRipple(vec2 m) {
  float gust = smoothstep(0.3, 0.75, pNoise(m * 0.12 + vec2(uTime * 0.05, uTime * 0.02)));
  return gust * (pNoise(m * 0.9 + vec2(uTime * 0.18, uTime * 0.1))
    + 0.4 * pNoise(m * 1.7 - vec2(uTime * 0.12, -uTime * 0.1)));
}
vec3 pLinear(vec3 c) { return pow(c, vec3(2.2)); }`;

/** How the sheet stands here, from the instance's colour, and where it is
 * not at all. */
const COLOUR = /* glsl */ `
float ice = vColor.r;
float murk = vColor.g;
float cover = vColor.b;
vec2 m = pMetres();
// How far in from the plot's edge, in metres.
float edge = min(min(vPlot.x, vPlot.z - vPlot.x), min(vPlot.y, vPlot.w - vPlot.y));
float low = pNoise(m * 0.8) * 0.65 + pNoise(m * 2.1) * 0.35;
if (cover < 0.999) {
  // Puddles, or patches of ice, in the low places away from the banks.
  float keep = low - (1.0 - cover) * 1.1 + 0.25 + min(edge, 0.6) * 0.35;
  if (keep < 0.5) discard;
}
// The banks show from about a quarter of a metre in; the water shallows
// into mud towards them.
float shore = 1.0 - smoothstep(0.2, 0.55, edge + (low - 0.5) * 0.2);
vec3 water = mix(vec3(0.2, 0.23, 0.15), vec3(0.2, 0.25, 0.14), murk);
water = mix(water, vec3(0.3, 0.25, 0.16), shore * 0.6);
// Thin grey ice, cracked, with a dusting of snow blown into drifts.
float crack = smoothstep(0.025, 0.0, abs(pNoise(m * 1.3) - 0.5));
float snow = smoothstep(0.35, 0.95, pNoise(m * 1.1 + 7.0) * 0.7 + pNoise(m * 4.0) * 0.3 + shore * 0.25);
vec3 frozen = mix(vec3(0.46, 0.52, 0.55), vec3(0.8, 0.82, 0.83), snow * 0.55);
frozen *= 1.0 - crack * 0.2;
diffuseColor.rgb = pLinear(mix(water, frozen, ice));
diffuseColor.a = mix(mix(0.7, 0.35, shore), 0.6 + 0.25 * snow, ice);`;

/** Ripples bend the normal, on water. */
const NORMAL = /* glsl */ `
if (vColor.r < 0.5) {
  vec2 m = pMetres();
  float e = 0.25;
  float r0 = pRipple(m);
  vec3 bend = vec3(r0 - pRipple(m + vec2(e, 0.0)), 0.0, r0 - pRipple(m + vec2(0.0, e))) / e;
  normal = normalize(normal + (viewMatrix * vec4(bend * 0.03, 0.0)).xyz);
}`;

/** The sky in the water, more as it is looked across. */
const REFLECT = /* glsl */ `
{
#if NUM_HEMI_LIGHTS > 0
  vec3 sky = hemisphereLights[0].skyColor;
#else
  vec3 sky = vec3(0.6, 0.7, 0.9);
#endif
  vec2 m = pMetres();
  float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  float fresnel = (0.42 + 0.45 * pow(1.0 - facing, 3.0))
    * (1.0 - 0.55 * murk) * (1.0 - 0.75 * shore);
  // Blue sky and white clouds drifting over it, broken a little where the
  // wind ruffles it.
  float cloud = pNoise(m * 0.2 + vec2(uTime * 0.03, uTime * 0.012)) * 0.65
    + pNoise(m * 0.55 + vec2(uTime * 0.05, 0.0)) * 0.35;
  cloud = smoothstep(0.5, 0.8, cloud);
  float ruffle = pRipple(m);
  float bright = dot(sky, vec3(0.3, 0.5, 0.2));
  vec3 mirrored = mix(sky * vec3(0.24, 0.36, 0.6), vec3(bright * 1.2), cloud);
  mirrored *= 1.0 + (ruffle - 0.4) * 0.1;
  outgoingLight = mix(outgoingLight, mirrored, fresnel * (1.0 - ice));
}`;

/** The sheets' squares, in metres, fine enough to lie on the ground. */
const CELL = 0.5;

/** One sheet over each rectangle, at a height, in metres; `aPlot` gives each
 * point its place in its rectangle and the rectangle's size. */
function sheets(rects: readonly Rect[], height: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const plots: number[] = [];
  const indices: number[] = [];
  for (const [west, east, north, south] of rects) {
    const first = positions.length / 3;
    const nx = Math.max(1, Math.ceil((east - west) / CELL));
    const nz = Math.max(1, Math.ceil((south - north) / CELL));
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = west + ((east - west) * i) / nx;
        const z = north + ((south - north) * j) / nz;
        positions.push(x, height, z);
        plots.push(x - west, z - north, east - west, south - north);
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = first + j * (nx + 1) + i;
        const b = a + nx + 1;
        indices.push(a, b, b + 1, a, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      positions.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute('aPlot', new THREE.Float32BufferAttribute(plots, 4));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}

/** How the water stands at each stage, as the instance's colour; none where
 * there is none. */
function standing(look: PaddyLook): THREE.Color | null {
  switch (look.field) {
    case 'water':
      return new THREE.Color(0, 0.2, 1);
    case 'seedlings':
      return new THREE.Color(0, 0.1, 1);
    case 'green':
      return new THREE.Color(0, 0.4 + 0.6 * look.grown, 1);
    case 'ripe':
      return new THREE.Color(0, 1, 0.3);
    case 'stubble':
      return new THREE.Color(0, 1, 0.2);
    case 'frozen':
      return new THREE.Color(1, 0, 0.42);
  }
}

export class PaddyWater {
  readonly group = new THREE.Group();
  #plots: Instances;
  #channels: Instances;
  #material: THREE.MeshPhongMaterial;
  #plotSheet = sheets(PADDY_WATER_RECTS, PADDY_WATER);
  #channelSheet = sheets([PADDY_CHANNEL], PADDY_CHANNEL_WATER);
  #time = {value: 0};
  #colour = new THREE.Color();

  constructor(fog: Fog) {
    const material = new THREE.MeshPhongMaterial({
      transparent: true,
      specular: 0x8f8f80,
      shininess: 90,
    });
    material.onBeforeCompile = shader => {
      shader.uniforms['uTime'] = this.#time;
      Object.assign(shader.uniforms, groundHeightUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${VERTEX_PARS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${FRAGMENT_PARS}`)
        .replace('#include <color_fragment>', COLOUR)
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>${NORMAL}`,
        )
        .replace(
          '#include <opaque_fragment>',
          `${REFLECT}\n#include <opaque_fragment>`,
        );
    };
    material.customProgramCacheKey = () => 'paddy-water';
    this.#material = fogged(material, fog);
    const options = {
      capacity: 8,
      colours: true,
      shadows: false,
      receives: true,
    };
    this.#plots = new Instances(this.#plotSheet, this.#material, options);
    this.#channels = new Instances(this.#channelSheet, this.#material, options);
    this.group.add(this.#plots.object, this.#channels.object);
  }

  begin(): void {
    this.#plots.begin();
    this.#channels.begin();
  }

  /** The water of a paddy placed by `matrix` (in metres, as its model). */
  add(matrix: THREE.Matrix4, look: PaddyLook): void {
    const colour = standing(look);
    if (colour) this.#plots.add(matrix, this.#colour.copy(colour));
    if (look.weir) {
      // The channel runs all year, and freezes with the plots.
      const ice = look.field === 'frozen' ? 1 : 0;
      this.#channels.add(matrix, this.#colour.setRGB(ice, 0.3, 1));
    }
  }

  end(): void {
    this.#plots.end();
    this.#channels.end();
  }

  frame(nowMs: number): void {
    // Kept small, so that the noise stays sharp however long the page runs.
    this.#time.value = (nowMs / 1000) % 3600;
  }

  dispose(): void {
    this.#plots.release();
    this.#channels.release();
    this.#plotSheet.dispose();
    this.#channelSheet.dispose();
    this.#material.dispose();
  }
}
