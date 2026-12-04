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
  PADDY_CHANNEL_HALF,
  PADDY_CHANNEL_WATER,
  PADDY_PLOTS,
  PADDY_WATER,
} from '../../../tools/art/designs/buildings/ricePaddy.ts';
import type {PaddyStage} from '../../../tools/art/designs/buildings/ricePaddy.ts';
import {
  boundsOf,
  fromLine,
  fromOutline,
} from '../../../tools/art/lib/outline.ts';
import {fogged, type Fog} from '../fog.ts';
import {groundHeightUniforms} from '../groundHeights.ts';
import {Instances} from '../instances.ts';
import {GROUND_AT} from './artMaterial.ts';

const VERTEX_PARS = /* glsl */ `
${GROUND_AT}
attribute float aEdge;
varying float vEdge;
varying vec3 vWorld;`;

/** Laid on the ground as the field is, then placed. */
const VERTEX = /* glsl */ `
vEdge = aEdge;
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
varying float vEdge;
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
float edge = vEdge;
float low = pNoise(m * 0.8) * 0.65 + pNoise(m * 2.1) * 0.35;
if (cover < 0.999) {
  // Puddles, or patches of ice, in the low places away from the banks.
  float keep = low - (1.0 - cover) * 1.1 + 0.25 + min(edge, 0.6) * 0.35;
  if (keep < 0.5) discard;
}
// The water shallows into mud towards the banks, far out in some places.
float shelf = 0.25 + 0.75 * pNoise(m * 0.7 + 3.0);
float shore = 1.0 - smoothstep(-0.05, shelf, edge + (low - 0.5) * 0.35);
// Silt hangs in it in slow drifts, with the mud showing through.
float silt = pNoise(m * 0.45 + 11.0) * 0.6 + pNoise(m * 1.3) * 0.4;
vec3 water = mix(vec3(0.24, 0.25, 0.16), vec3(0.2, 0.24, 0.13), murk);
water = mix(water, vec3(0.4, 0.33, 0.2), clamp(smoothstep(0.35, 0.8, silt) * 0.65 + shore * 0.7, 0.0, 1.0));
// Thin grey ice, cracked, with a dusting of snow blown into drifts.
float crack = smoothstep(0.025, 0.0, abs(pNoise(m * 1.3) - 0.5));
float snow = smoothstep(0.35, 0.95, pNoise(m * 1.1 + 7.0) * 0.7 + pNoise(m * 4.0) * 0.3 + shore * 0.25);
vec3 frozen = mix(vec3(0.5, 0.56, 0.62), vec3(0.93, 0.96, 1.0), snow * 0.85);
frozen *= 1.0 - crack * 0.2;
diffuseColor.rgb = pLinear(mix(water, frozen, ice));
diffuseColor.a = mix(mix(0.78, 0.12, shore * shore), 0.6 + 0.25 * snow, ice);`;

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
  float fresnel = (0.3 + 0.5 * pow(1.0 - facing, 3.0))
    * (1.0 - 0.55 * murk) * (1.0 - 0.85 * shore) * (1.0 - 0.35 * smoothstep(0.35, 0.8, silt));
  // Blue sky and white clouds drifting over it, broken a little where the
  // wind ruffles it.
  float cloud = pNoise(m * 0.2 + vec2(uTime * 0.03, uTime * 0.012)) * 0.65
    + pNoise(m * 0.55 + vec2(uTime * 0.05, 0.0)) * 0.35;
  cloud = smoothstep(0.5, 0.8, cloud);
  float ruffle = pRipple(m);
  float bright = dot(sky, vec3(0.3, 0.5, 0.2));
  vec3 mirrored = mix(sky * vec3(0.58, 0.6, 0.5), vec3(bright * 1.2), cloud);
  mirrored *= 1.0 + (ruffle - 0.4) * 0.1;
  outgoingLight = mix(outgoingLight, mirrored, fresnel * (1.0 - ice));
}`;

/** The sheets' squares, in metres, fine enough to lie on the ground and to
 * follow the banks. */
const CELL = 0.3;

/** How far a plot's sheet reaches past its outline, so that it meets the
 * banks wherever they crumble. */
const PAST = 0.15;

/** A sheet at a height, in metres, over where `edge` says how far in from the
 * water's edge a spot is, as far as `PAST` out of it. */
function sheet(
  [west, east, north, south]: readonly [number, number, number, number],
  cell: number,
  edge: (x: number, z: number) => number,
  height: number,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const edges: number[] = [];
  const indices: number[] = [];
  const nx = Math.ceil((east - west) / cell);
  const nz = Math.ceil((south - north) / cell);
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = west + ((east - west) * i) / nx;
      const z = north + ((south - north) * j) / nz;
      positions.push(x, height, z);
      edges.push(edge(x, z));
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + nx + 1;
      if (Math.max(edges[a]!, edges[b]!, edges[a + 1]!, edges[b + 1]!) < -PAST)
        continue;
      indices.push(a, b, b + 1, a, b + 1, a + 1);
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
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edges, 1));
  g.setIndex(indices);
  g.computeBoundingSphere();
  return g;
}

function plotSheet(): THREE.BufferGeometry {
  const all = boundsOf(PADDY_PLOTS.flatMap(p => p.outline));
  return sheet(
    [all[0] - PAST, all[1] + PAST, all[2] - PAST, all[3] + PAST],
    CELL,
    (x, z) => -Math.min(...PADDY_PLOTS.map(p => fromOutline(x, z, p.outline))),
    PADDY_WATER,
  );
}

/** A ribbon along the channel: deep close to its stones. */
function channelSheet(): THREE.BufferGeometry {
  const [west, east, north, south] = boundsOf(PADDY_CHANNEL);
  const half = PADDY_CHANNEL_HALF;
  return sheet(
    [west - half, east + half, north, south],
    half,
    (x, z) => (half - fromLine(x, z, PADDY_CHANNEL)) * 6,
    PADDY_CHANNEL_WATER,
  );
}

/** How the water stands at each stage, as the instance's colour; none where
 * there is none. */
function standing(look: PaddyStage): THREE.Color | null {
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
  #plotSheet = plotSheet();
  #channelSheet = channelSheet();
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
  add(matrix: THREE.Matrix4, look: PaddyStage): void {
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
