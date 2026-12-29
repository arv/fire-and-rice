/**
 * Small hard things thrown off by a blow or a hoof: chips of wood and stone,
 * clods of earth, mud and snow, and sparks. Each flies off, falls, and lies
 * where it lands until it fades; a spark glows and is drawn out along its
 * way.
 *
 * As with the dust (dust.ts), each is written once (slotRing.ts) and the
 * vertex shader works out the rest from the game's clock. One draw call for
 * all of them: the blending is premultiplied, so that a chip covers what is
 * behind it and a spark adds its light to it.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {fogged, type Fog} from '../fog.ts';
import {SlotRing} from './slotRing.ts';

/** Flecks the ring holds. */
const FLECKS = 4096;
/** Tiles a second, each second. */
export const GRAVITY = 9.81 / METRES_PER_TILE;

/** One fleck, in tiles and seconds. */
export interface Fleck {
  x: number;
  y: number;
  z: number;
  /** Its speed as it flies off. */
  goX: number;
  goY: number;
  goZ: number;
  life: number;
  /** Half its length. */
  size: number;
  /** The height it falls to. */
  floor: number;
  /** How it is turned and tumbles, 0..1. */
  seed: number;
  /** Its colour, linear: of its light, for a spark. */
  tone: readonly [number, number, number];
  spark: boolean;
}

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uTime;
uniform float uPixels;
attribute vec4 aOrigin;
attribute vec4 aGo;
attribute vec4 aShape;
attribute vec4 aTone;
varying vec2 vAt;
varying float vAlpha;
varying float vSpark;
varying float vFace;
varying vec3 vTone;
void main() {
  float t = uTime - aOrigin.w;
  float age = t / aGo.w;
  if ( age < 0.0 || age >= 1.0 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  // It lies where it came down.
  const float g = ${GRAVITY.toFixed(4)};
  float over = max( aOrigin.y - aShape.y, 0.0 );
  float air = min( t, ( aGo.y + sqrt( aGo.y * aGo.y + 2.0 * g * over ) ) / g );
  vec3 transformed = aOrigin.xyz + aGo.xyz * air;
  transformed.y -= 0.5 * g * air * air;
  #include <project_vertex>
  float spark = aTone.w;
  // Never under a pixel and a half, fainter instead.
  float pixels = aShape.x * uPixels / max( -mvPosition.z, 0.1 );
  float size = aShape.x * max( pixels, 1.5 ) / pixels;
  float roll = aShape.z * 6.2832 + ( aShape.z - 0.5 ) * 40.0 * air;
  vec2 along = vec2( cos( roll ), sin( roll ) );
  if ( spark > 0.5 ) {
    vec2 way = ( viewMatrix * vec4( aGo.x, aGo.y - g * air, aGo.z, 0.0 ) ).xy;
    along = way / max( length( way ), 1e-4 );
  }
  // A chip shows its face and its edge by turns as it tumbles.
  vFace = abs( cos( roll * 1.7 ) );
  float wide = spark > 0.5 ? 0.3 : 0.35 + 0.4 * vFace;
  mvPosition.xy += ( along * position.x + vec2( -along.y, along.x ) * position.y * wide ) * size;
  // Clear of the ground it lies on.
  mvPosition.xyz += normalize( -mvPosition.xyz ) * size;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
  vAt = position.xy;
  vSpark = spark;
  vTone = aTone.rgb;
  vAlpha = min( 1.0, pixels / 1.5 ) * ( 1.0 - smoothstep( spark > 0.5 ? 0.3 : 0.7, 1.0, age ) );
}`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <lights_pars_begin>
#include <fog_pars_fragment>
varying vec2 vAt;
varying float vAlpha;
varying float vSpark;
varying float vFace;
varying vec3 vTone;
void main() {
  // Square corners knocked off a chip; a spark soft all round.
  float edge = vSpark > 0.5
    ? 1.0 - smoothstep( 0.2, 1.0, length( vAt ) )
    : 1.0 - smoothstep( 1.25, 1.45, abs( vAt.x ) + abs( vAt.y ) );
  float a = edge * vAlpha;
  if ( a < 0.004 ) discard;
  vec3 colour = vTone;
  if ( vSpark < 0.5 ) {
    vec3 light = ambientLightColor;
    #if NUM_HEMI_LIGHTS > 0
      light += mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, 0.75 ) * 0.65;
    #endif
    #if NUM_DIR_LIGHTS > 0
      light += directionalLights[ 0 ].color * mix( 0.35, 0.9, vFace );
    #endif
    colour *= light * RECIPROCAL_PI;
  }
  gl_FragColor = vec4( colour, a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
  #include <dithering_fragment>
  // Last, once it is graded: a spark hides nothing behind it.
  gl_FragColor = vec4( gl_FragColor.rgb * a, a * ( 1.0 - vSpark ) );
}`;

function quad(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0],
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  return geometry;
}

export class Flecks {
  readonly mesh: THREE.Mesh;
  #ring: SlotRing;
  #uTime = {value: 0};

  constructor(fog: Fog) {
    const geometry = quad();
    this.#ring = new SlotRing(geometry, FLECKS, [
      'aOrigin',
      'aGo',
      'aShape',
      'aTone',
    ]);
    const material = fogged(
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.lights,
          THREE.UniformsLib.fog,
        ]),
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        lights: true,
        fog: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
      fog,
    );
    const uPixels = {value: 1};
    Object.assign(material.uniforms, {uTime: this.#uTime, uPixels});
    // Always in the scene, as the dust is.
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    const size = new THREE.Vector2();
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(size);
      uPixels.value = (camera.projectionMatrix.elements[5]! * size.y) / 2;
    };
  }

  /** The game's clock, for this frame's flecks. */
  time(seconds: number): void {
    this.#uTime.value = seconds;
    this.#ring.time(seconds);
  }

  throw(f: Fleck): void {
    const now = this.#uTime.value;
    this.#ring.add(
      now + f.life,
      [f.x, f.y, f.z, now],
      [f.goX, f.goY, f.goZ, f.life],
      [f.size, f.floor, f.seed, 0],
      [...f.tone, f.spark ? 1 : 0],
    );
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
