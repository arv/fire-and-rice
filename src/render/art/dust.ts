/**
 * Dust: soft puffs that burst out, rise a little, swell and thin into the
 * air. One at a time (`puff`) for what hammers and hooves raise (effects.ts),
 * or as a ring of them round the foot of a building's walls (`burst`) as it
 * comes down or is finished. A fight's end is smokier than a demolition's:
 * darker, more of it, and it climbs higher before it goes.
 *
 * The puffs are the smoke's (art/smoke.ts), painted and lit the same way, and
 * like the smoke they cost the processor nothing a frame: each is written
 * once (slotRing.ts), and the vertex shader works out where it is from the
 * game's clock. One draw call for all the dust there is.
 */
import * as THREE from 'three';
import {hash2} from '../../shared/math.ts';
import type {CollapseStyle} from '../collapse.ts';
import {fogged, type Fog} from '../fog.ts';
import {SlotRing} from './slotRing.ts';

/** Puffs the ring holds. */
const DUST_PUFFS = 4096;

/** How a building's cloud goes up: as it comes down, or as the last plank is
 * in and the dust of the work is shaken out. */
export type BurstStyle = CollapseStyle | 'finished';

/** One puff, in tiles and seconds. */
export interface Puff {
  x: number;
  y: number;
  z: number;
  /** How far it is blown along the ground, and how high it rises. */
  outX: number;
  outZ: number;
  rise: number;
  /** How long until it starts, and how long it then lives. */
  wait?: number;
  life: number;
  /** Its radius as it starts, and how much that grows. */
  size: number;
  swell: number;
  /** How thick, 0..1. */
  thick: number;
  /** Which way it is turned and which of the painted puffs it is, 0..1. */
  seed: number;
  /** Its colour, linear. */
  tone: readonly [number, number, number];
}

interface Manner {
  /** Puffs a tile of the building's side, and the least. */
  perSide: number;
  least: number;
  /** How long the first puffs wait, and how much later the last, seconds. */
  wait: number;
  spread: number;
  /** A puff's life, seconds, and what it may add. */
  life: number;
  more: number;
  /** How high it rises, tiles, and what it may add. */
  rise: number;
  rises: number;
  /** How thick, 0..1. */
  thick: number;
  /** Its colour, linear, and how far it may stray from it. */
  tone: readonly [number, number, number];
  stray: number;
}

const MANNERS: Readonly<Record<BurstStyle, Manner>> = {
  // Plaster and earth, shaken out of the walls.
  orderly: {
    perSide: 4,
    least: 9,
    wait: 0.1,
    spread: 0.6,
    life: 1.5,
    more: 0.7,
    rise: 0.35,
    rises: 0.35,
    thick: 0.9,
    tone: [0.62, 0.54, 0.41],
    stray: 0.08,
  },
  // Sawdust and plaster: pale, low and soon gone.
  finished: {
    perSide: 4,
    least: 8,
    wait: 0,
    spread: 0.25,
    life: 0.9,
    more: 0.5,
    rise: 0.15,
    rises: 0.2,
    thick: 0.6,
    tone: [0.68, 0.58, 0.42],
    stray: 0.06,
  },
  // Timber, thatch and ash: darker, and more of it, and quicker.
  rough: {
    perSide: 6,
    least: 14,
    wait: 0,
    spread: 0.45,
    life: 2,
    more: 0.9,
    rise: 0.45,
    rises: 0.55,
    thick: 1,
    tone: [0.2, 0.18, 0.16],
    stray: 0.07,
  },
};

const PUFF_VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uTime;
attribute vec4 aOrigin;
attribute vec4 aDrift;
attribute vec4 aShape;
attribute vec4 aTone;
varying vec2 vAt;
varying vec2 vSpin;
varying vec2 vCell;
varying float vAge;
varying float vAlpha;
varying vec3 vTone;
void main() {
  float age = ( uTime - aOrigin.w ) / aDrift.w;
  if ( age <= 0.0 || age >= 1.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  // Out in a burst that slows, up and then lazily on.
  float away = 1.0 - pow( 1.0 - age, 2.4 );
  float up = 1.0 - pow( 1.0 - age, 1.7 );
  vec3 centre = aOrigin.xyz + vec3( aDrift.x * away, aDrift.z * up, aDrift.y * away );
  // What is left hangs on the village's wind, from the west.
  centre.xz += vec2( 0.45, 0.16 ) * 0.3 * age * age;
  float radius = aShape.x + aShape.y * pow( age, 0.6 );
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 high = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  vec3 transformed = centre + ( right * position.x + high * position.y ) * radius;
  #include <project_vertex>
  // Drawn as if a little nearer, so that it does not cut into the walls.
  mvPosition.xyz += normalize( -mvPosition.xyz ) * radius * 0.6;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
  float roll = aShape.w * 6.2832 + age * ( aShape.w - 0.5 );
  vSpin = vec2( cos( roll ), sin( roll ) );
  vAt = position.xy;
  vCell = floor( vec2( fract( aShape.w * 7.0 ), fract( aShape.w * 13.0 ) ) * 2.0 ) * 0.5;
  vAge = age;
  vAlpha = aShape.z * smoothstep( 0.0, 0.07, age ) * pow( 1.0 - age, 1.5 );
  vTone = aTone.rgb;
}`;

const PUFF_FRAGMENT = /* glsl */ `
#include <common>
#include <lights_pars_begin>
#include <fog_pars_fragment>
uniform sampler2D uPuff;
varying vec2 vAt;
varying vec2 vSpin;
varying vec2 vCell;
varying float vAge;
varying float vAlpha;
varying vec3 vTone;
void main() {
  vec2 at = mat2( vSpin.x, vSpin.y, -vSpin.y, vSpin.x ) * vAt;
  if ( dot( at, at ) > 1.0 ) discard;
  vec4 t = texture2D( uPuff, vCell + ( at * 0.49 + 0.5 ) * 0.5 );
  // An old puff thins by the grain, into wisps.
  float thin = vAge * 0.7;
  float a = t.r * smoothstep( thin - 0.1, thin + 0.35, t.a ) * vAlpha;
  if ( a < 0.004 ) discard;
  vec2 nxy = mat2( vSpin.x, -vSpin.y, vSpin.y, vSpin.x ) * ( t.gb * 2.0 - 1.0 );
  vec3 n = normalize( vec3( nxy, 0.45 ) );
  vec3 light = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
    light += mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, 0.5 + 0.5 * n.y ) * 0.65;
  #endif
  #if NUM_DIR_LIGHTS > 0
    float sun = smoothstep( -0.15, 0.45, dot( n, directionalLights[ 0 ].direction ) );
    light += directionalLights[ 0 ].color * sun * 0.75;
  #endif
  vec3 colour = vTone * light * RECIPROCAL_PI;
  gl_FragColor = vec4( colour, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <dithering_fragment>
}`;

/** An octagon round the unit circle, for a puff, as the smoke's. */
function octagon(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  const reach = 1 / Math.cos(Math.PI / 8);
  const corners: number[] = [];
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) * Math.PI) / 4;
    corners.push(Math.cos(angle) * reach, Math.sin(angle) * reach, 0);
  }
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(corners, 3),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]);
  geometry.instanceCount = 0;
  return geometry;
}

export class Dust {
  readonly mesh: THREE.Mesh;
  #ring: SlotRing;
  #uTime = {value: 0};

  /** `puff` is the smoke's painted puffs, which stay the smoke's. */
  constructor(fog: Fog, puff: THREE.Texture) {
    const geometry = octagon();
    this.#ring = new SlotRing(geometry, DUST_PUFFS, [
      'aOrigin',
      'aDrift',
      'aShape',
      'aTone',
    ]);
    const material = fogged(
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.lights,
          THREE.UniformsLib.fog,
        ]),
        vertexShader: PUFF_VERTEX,
        fragmentShader: PUFF_FRAGMENT,
        transparent: true,
        depthWrite: false,
        lights: true,
        fog: true,
      }),
      fog,
    );
    // The merged uniforms are copies: these are shared.
    Object.assign(material.uniforms, {
      uTime: this.#uTime,
      uPuff: {value: puff},
    });
    // Always in the scene, with nothing to draw until there is dust, so that
    // its shader is compiled with the rest and the first puff does not stall.
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** The game's clock, for this frame's puffs. */
  time(seconds: number): void {
    this.#uTime.value = seconds;
    this.#ring.time(seconds);
  }

  puff(p: Puff): void {
    const born = this.#uTime.value + (p.wait ?? 0);
    this.#ring.add(
      born + p.life,
      [p.x, p.y, p.z, born],
      [p.outX, p.outZ, p.rise, p.life],
      [p.size, p.swell, p.thick, p.seed],
      [...p.tone, 0],
    );
  }

  /**
   * A cloud round a building `side` tiles across, its middle at (x, z) and
   * its feet at `y`, starting now. `seed` makes it this building's own.
   */
  burst(
    x: number,
    y: number,
    z: number,
    side: number,
    style: BurstStyle,
    seed: number,
  ): void {
    const m = MANNERS[style];
    const n = Math.max(m.least, Math.round(m.perSide * side + 6));
    const scale = 0.8 + 0.3 * side;
    for (let i = 0; i < n; i++) {
      const r = (k: number): number => hash2(seed * 131 + i, k);
      const angle = (i / n) * Math.PI * 2 + (r(1) - 0.5) * 1.1;
      const ring = side * (0.34 + 0.18 * r(2));
      const size = (0.11 + 0.06 * r(3)) * scale;
      const out = side * (0.14 + 0.3 * r(5));
      const stray = 1 + (r(11) - 0.5) * 2 * m.stray * 4;
      this.puff({
        x: x + Math.cos(angle) * ring,
        y: y + size * 0.5,
        z: z + Math.sin(angle) * ring,
        outX: Math.cos(angle) * out,
        outZ: Math.sin(angle) * out,
        rise: m.rise + m.rises * r(6),
        wait: m.wait + m.spread * r(4),
        life: m.life + m.more * r(7),
        size,
        swell: (0.3 + 0.25 * r(8)) * scale,
        thick: m.thick * (0.8 + 0.2 * r(9)),
        seed: r(10),
        tone: [m.tone[0] * stray, m.tone[1] * stray, m.tone[2] * stray],
      });
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
