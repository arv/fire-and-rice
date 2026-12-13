/**
 * The fire in the workshops' hearths, as particles: a bed of charcoal with
 * glowing cracks between the lumps, and over it soft tongues of flame that
 * leave the bed bright yellow-white, rise, narrow, redden and break up, with
 * the odd spark. The smelter burns along its whole charge; the forges are low
 * hearths of hot charcoal whose short flames swell with each pull of the
 * bellows (in step with the puffs of their smoke, art/smoke.ts).
 *
 * A fire lights as its workshop sets to work and banks as the work stops: the
 * flames sink into the bed, the bed dulls to a few red cracks and then to cold
 * charcoal, at the same pace as the warm light on the ground (fireGlow.ts).
 *
 * All on the graphics chip, as the smoke is: the processor keeps one number a
 * fire (how lit it is) and hands each fire over as a few uniforms; one
 * instanced quad a particle, placed by the vertex shader from its slot, a
 * hash, and the game's clock, so it stands still while the game is paused.
 * Slot 0 of a fire is its bed, lying on the charcoal of the model; the
 * tongues and sparks after it face the camera. One draw call for every fire
 * in view.
 *
 * Fire gives light rather than takes it, but not only: each particle adds its
 * colour and also covers a little of what is behind it, so that it reads as
 * flame on snow as well as on dark wood. It is depth-tested, so no roof or
 * wall shows it, and only shows where the ground is in sight now.
 */
import * as THREE from 'three';
import {hash2} from '../../shared/math.ts';
import {BANKS, COLD, LIGHTS, flicker} from '../fireGlow.ts';
import type {Fog} from '../fog.ts';
import {HASH} from './smoke.ts';

/** A hearth, in tiles about its building's middle as it stands unturned. */
export interface Hearth {
  x: number;
  y: number;
  z: number;
  /** Half the bed's length (east to west) and width, tiles. */
  long: number;
  wide: number;
  /** How high its tallest tongues reach, tiles. */
  flame: number;
  tongues: number;
  sparks: number;
}

/** The most fires drawn at once, and the slots a fire has: its bed, its
 * tongues, its sparks. */
const MOST = 64;
const MOST_TONGUES = 40;
const MOST_SPARKS = 8;
const SLOTS = 1 + MOST_TONGUES + MOST_SPARKS;
const FIRE_VECS = 4;
const LONGEST_STEP = 0.1;
/** The share of a fire's light drawn over the smoke, not under it: all that
 * shows of it through a puff that hides everything behind. */
const THROUGH = 0.3;

interface Fire {
  level: number;
  frame: number;
}

export class ForgeFire {
  readonly mesh: THREE.Mesh;
  #u: {
    uFires: {value: Float32Array};
    uTime: {value: number};
    uPixels: {value: number};
  };
  #fires = new Map<number, Fire>();
  #count = 0;
  #frame = 0;
  #seconds = 0;
  #step = 0;
  #last: number | null = null;
  #view: THREE.Frustum | null = null;
  #sphere = new THREE.Sphere();
  #size = new THREE.Vector2();

  constructor(fog: Fog) {
    this.#u = {
      uFires: {value: new Float32Array(MOST * FIRE_VECS * 4)},
      uTime: {value: 0},
      uPixels: {value: 1},
    };
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0],
        3,
      ),
    );
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.instanceCount = 0;
    // Drawn in three passes about the smoke (art/smoke.ts) and the other
    // drifting things at order 2: most of its light before them, so that a
    // puff drifting in front of the hearth hides it; then its depth where it
    // is dense, so that a puff behind it does not; and the rest of its light
    // after them, so that a fire still glows through its smoke a little.
    // Where no smoke is the two lights add up to the whole fire.
    type Pass = 'under' | 'depth' | 'over';
    const fire = (pass: Pass): THREE.ShaderMaterial => {
      const depth = pass === 'depth';
      const material = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.lights,
          THREE.UniformsLib.fog,
        ]),
        defines: {
          SHARE: (pass === 'over' ? THROUGH : 1 - THROUGH).toFixed(3),
          ...(pass === 'over' ? {OVER: ''} : depth ? {DEPTH: ''} : {}),
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: depth,
        colorWrite: !depth,
        // Its colour added, less what its alpha covers first.
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        lights: true,
        fog: true,
        // The bed is seen from above, the tongues from the front.
        side: THREE.DoubleSide,
      });
      // The merged uniforms are copies: these and the fog of war's are
      // shared.
      Object.assign(material.uniforms, this.#u, fog.uniforms);
      return material;
    };
    this.mesh = new THREE.Mesh(geometry, fire('under'));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1.5;
    this.mesh.visible = false;
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      renderer.getDrawingBufferSize(this.#size);
      this.#u.uPixels.value =
        (camera.projectionMatrix.elements[5]! * this.#size.y) / 2;
    };
    // Shown and hidden with the fire they are part of.
    for (const [pass, order] of [
      ['depth', 1.6],
      ['over', 2.5],
    ] as const) {
      const mesh = new THREE.Mesh(geometry, fire(pass));
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.mesh.add(mesh);
    }
  }

  /** Start a frame on the game's clock; fires outside `view` are not
   * drawn. */
  begin(nowMs: number, view: THREE.Frustum | null): void {
    this.#step =
      this.#last === null
        ? 0
        : Math.max(0, Math.min(LONGEST_STEP, (nowMs - this.#last) / 1000));
    this.#last = nowMs;
    this.#seconds = nowMs / 1000;
    this.#view = view;
    this.#frame++;
    this.#count = 0;
  }

  /**
   * A workshop's hearth, lit or not: asked once a frame for each one in
   * sight, so that it can bank. `at` is the bed's middle on the map, `turn`
   * the building's, `bellows` how hard they blow now (0..1).
   */
  hearth(
    id: number,
    hearth: Hearth,
    at: {x: number; y: number; z: number},
    turn: number,
    lit: boolean,
    bellows: number,
  ): void {
    let fire = this.#fires.get(id);
    if (!fire) {
      if (!lit) return;
      fire = {level: 0, frame: this.#frame};
      this.#fires.set(id, fire);
    }
    fire.frame = this.#frame;
    const rate = lit ? LIGHTS : BANKS;
    fire.level += ((lit ? 1 : 0) - fire.level) * Math.min(1, this.#step * rate);
    if (!lit && fire.level < COLD) {
      this.#fires.delete(id);
      return;
    }
    if (this.#count >= MOST) return;
    if (this.#view) {
      this.#sphere.center.set(at.x, at.y + hearth.flame / 2, at.z);
      this.#sphere.radius = Math.hypot(hearth.long, hearth.wide) + hearth.flame;
      if (!this.#view.intersectsSphere(this.#sphere)) return;
    }
    this.#u.uFires.value.set(
      [
        at.x,
        at.y,
        at.z,
        fire.level,
        hearth.long,
        hearth.wide,
        hearth.flame,
        turn,
        bellows,
        Math.floor(hash2(id, 61) * 65536),
        Math.min(MOST_TONGUES, hearth.tongues),
        Math.min(MOST_SPARKS, hearth.sparks),
        // The flicker of the light it casts, on its bed.
        fire.level * flicker(this.#seconds, id),
        0,
        0,
        0,
      ],
      this.#count * FIRE_VECS * 4,
    );
    this.#count++;
  }

  end(): void {
    for (const [id, fire] of this.#fires) {
      if (fire.frame !== this.#frame) this.#fires.delete(id);
    }
    this.#u.uTime.value = this.#seconds % 3600;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount =
      this.#count * SLOTS;
    this.mesh.visible = this.#count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    for (const mesh of [this.mesh, ...this.mesh.children]) {
      ((mesh as THREE.Mesh).material as THREE.Material).dispose();
    }
  }
}

const VERTEX = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform vec4 uFires[ ${MOST * FIRE_VECS} ];
uniform float uTime;
uniform float uPixels;
uniform sampler2D uFogMap;
uniform float uFogSize;
uniform float uFogOn;
${HASH}
// 0 the bed, 1 a tongue, 2 a spark.
flat varying int vMode;
varying vec2 vAt;
varying vec4 vData;
varying float vAlpha;
void hide() { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); vMode = 3; }
void main() {
  int fire = gl_InstanceID / ${SLOTS};
  int k = gl_InstanceID - fire * ${SLOTS};
  vec4 f0 = uFires[ fire * ${FIRE_VECS} ];
  vec4 f1 = uFires[ fire * ${FIRE_VECS} + 1 ];
  vec4 f2 = uFires[ fire * ${FIRE_VECS} + 2 ];
  vec4 f3 = uFires[ fire * ${FIRE_VECS} + 3 ];
  float level = f0.w;
  int seed = int( f2.y );
  int tongues = int( f2.z + 0.5 );
  int sparks = int( f2.w + 0.5 );
  // The bed's length and width, on the map.
  vec2 along = vec2( cos( f1.w ), -sin( f1.w ) );
  vec2 across = vec2( sin( f1.w ), cos( f1.w ) );
  // Only where the ground is in sight now.
  float seen = uFogOn > 0.5 ? smoothstep( 0.5, 1.0, textureLod( uFogMap, f0.xz / uFogSize, 0.0 ).r ) : 1.0;
  if ( seen <= 0.0 ) { hide(); return; }
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 back = vec3( viewMatrix[ 0 ][ 2 ], viewMatrix[ 1 ][ 2 ], viewMatrix[ 2 ][ 2 ] );
  vec3 transformed;
  float toward = 0.0;
  if ( k == 0 ) {
    // The bed, lying on the model's charcoal, a little past its edge so that
    // the lumps there can be ragged.
    vMode = 0;
    vec2 p = position.xy * 1.12;
    vec2 off = along * p.x * f1.x + across * p.y * f1.y;
    transformed = vec3( f0.x + off.x, f0.y + 0.008, f0.z + off.y );
    vAt = p;
    // Its size in lumps, and how lit.
    vData = vec4( f1.xy * 4.0, f3.x, float( seed % 97 ) );
    vAlpha = seen * smoothstep( 0.0, 0.15, level );
  } else if ( k <= tongues ) {
    // A tongue: each slot burns again and again, each time from a new place
    // on the bed, so the fire never repeats.
    vMode = 1;
    vec4 s = smokeHash( k, seed );
    float span = mix( 0.5, 0.85, s.x ) * ( 0.8 + 0.5 * sqrt( f1.z * 4.0 ) );
    float beat = uTime / span + s.y * 17.0;
    float life = fract( beat );
    vec4 r = smokeHash( int( floor( beat ) ), seed * 31 + k );
    // Heaped toward the middle of the bed.
    vec2 q = ( r.xy * 2.0 - 1.0 );
    q = mix( q, q * abs( q ), 0.5 ) * vec2( 0.9, 0.55 );
    float flames = smoothstep( 0.35, 0.95, level );
    float h = f1.z * ( 0.45 + 0.55 * r.z ) * ( 1.0 + 0.8 * f2.x ) * flames * ( 1.0 - 0.45 * q.x * q.x );
    if ( h < 0.003 ) { hide(); return; }
    float w = h * ( 0.5 + 0.25 * r.w ) * ( 1.0 + 0.2 * f2.x );
    vec2 off = along * q.x * f1.x + across * q.y * f1.y;
    // It rises off the bed as it lives, and is gone by the top.
    vec3 base = vec3( f0.x + off.x, f0.y + h * 0.35 * life * life, f0.z + off.y );
    // Up the screen, but as long as it would look on the map, and never
    // flat even from right above.
    vec3 high = vec3( 0.0, 1.0, 0.0 ) - back * back.y;
    float tall = length( high );
    high *= max( tall, 0.6 ) / tall;
    float y = position.y * 0.5 + 0.5;
    float sway = ( sin( uTime * 2.7 + r.x * 40.0 ) + 0.6 * sin( uTime * 4.3 + r.y * 40.0 ) ) * 0.1;
    transformed = base + right * w * ( position.x * 0.5 + sway * y * y ) + high * y * h;
    vAt = vec2( position.x, y );
    vData = vec4( life, r.w * 7.0 + float( k ), h, 0.0 );
    vAlpha = seen * flames;
    toward = w * 0.6;
  } else if ( k <= tongues + sparks ) {
    // A spark, every so often, more when the bellows blow.
    vMode = 2;
    int i = k - tongues;
    vec4 s = smokeHash( i, seed + 977 );
    float span = mix( 0.8, 1.4, s.x );
    float beat = uTime / span + s.y * 31.0;
    float life = fract( beat );
    vec4 r = smokeHash( int( floor( beat ) ), seed * 17 + i );
    float alight = r.x < 0.35 + 0.4 * f2.x ? smoothstep( 0.5, 1.0, level ) : 0.0;
    if ( alight <= 0.0 ) { hide(); return; }
    float tau = life * span;
    vec2 q = ( r.yz * 2.0 - 1.0 ) * vec2( 0.7, 0.45 );
    vec2 off = along * q.x * f1.x + across * q.y * f1.y;
    vec2 drift = ( r.zw * 2.0 - 1.0 ) * 0.06 * life;
    float up = ( f1.z * 1.2 + 0.12 * r.w ) * ( 1.0 - ( 1.0 - life ) * ( 1.0 - life ) );
    vec2 flick = vec2( sin( tau * 17.0 + r.y * 40.0 ), cos( tau * 13.0 + r.z * 40.0 ) ) * 0.015 * life;
    vec3 centre = vec3( f0.x + off.x + drift.x + flick.x, f0.y + up, f0.z + off.y + drift.y + flick.y );
    vec4 view = viewMatrix * vec4( centre, 1.0 );
    // A speck: never under a pixel and a half, fainter instead.
    float size = 0.006;
    float pixels = size * uPixels / max( -view.z, 0.1 );
    float shown = max( pixels, 1.5 );
    transformed = centre + ( right * position.x + cross( back, right ) * position.y ) * size * shown / pixels;
    vAt = position.xy;
    vData = vec4( life, 0.0, 0.0, 0.0 );
    vAlpha = seen * alight * min( 1.0, pixels / 1.5 ) * ( 1.0 - life ) * smoothstep( 0.0, 0.05, life )
      * ( 0.6 + 0.4 * sin( tau * 23.0 + r.w * 9.0 ) );
  } else {
    hide();
    return;
  }
  #include <project_vertex>
  // A tongue is drawn a little nearer, so as not to cut into the hearth's
  // back wall.
  mvPosition.xyz += normalize( -mvPosition.xyz ) * toward;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <lights_pars_begin>
#include <fog_pars_fragment>
uniform float uTime;
flat varying int vMode;
varying vec2 vAt;
varying vec4 vData;
varying float vAlpha;
float fireHash( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
vec2 fireHash2( vec2 p ) {
  float a = fireHash( p );
  return vec2( a, fireHash( p + a * 17.0 ) );
}
float fireNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( fireHash( i ), fireHash( i + vec2( 1.0, 0.0 ) ), f.x ),
    mix( fireHash( i + vec2( 0.0, 1.0 ) ), fireHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
// Fire's colours by how hot: deep red, orange, yellow, nearly white.
vec3 fireColour( float t ) {
  t = clamp( t, 0.0, 1.0 );
  vec3 c = mix( vec3( 0.2, 0.012, 0.0 ), vec3( 0.75, 0.09, 0.01 ), smoothstep( 0.0, 0.3, t ) );
  c = mix( c, vec3( 1.0, 0.36, 0.04 ), smoothstep( 0.25, 0.55, t ) );
  c = mix( c, vec3( 1.0, 0.72, 0.22 ), smoothstep( 0.5, 0.8, t ) );
  return mix( c, vec3( 1.0, 0.93, 0.72 ), smoothstep( 0.8, 1.0, t ) );
}
void main() {
  if ( vMode == 3 || vAlpha <= 0.0 ) discard;
  // What it adds, and how much of what is behind it it covers.
  vec3 light;
  float cover;
  if ( vMode == 0 ) {
    // The bed: lumps of charcoal, the cracks between them glowing, each lump
    // breathing on its own; the middle hottest.
    vec2 g = vAt * vData.xy * 7.0;
    vec2 cell = floor( g );
    vec2 inCell = fract( g );
    float f1 = 8.0;
    float f2 = 8.0;
    vec2 near = vec2( 0.0 );
    for ( int j = -1; j <= 1; j++ ) {
      for ( int i = -1; i <= 1; i++ ) {
        vec2 o = vec2( float( i ), float( j ) );
        vec2 c = o + 0.15 + 0.7 * fireHash2( cell + o + vData.w );
        float d = length( c - inCell );
        if ( d < f1 ) { f2 = f1; f1 = d; near = cell + o; }
        else if ( d < f2 ) { f2 = d; }
      }
    }
    vec2 h = fireHash2( near + vData.w * 3.0 );
    // A lump whose middle is off the bed is not there: a ragged edge.
    vec2 centre = ( near + 0.5 ) / ( vData.xy * 7.0 );
    float edge = max( abs( centre.x ), abs( centre.y ) );
    float there = 1.0 - smoothstep( 0.9, 1.05, edge + 0.12 * h.x );
    if ( there <= 0.0 ) discard;
    // Hot patches that come and go slowly over the bed, and each lump
    // breathing on its own.
    float patches = fireNoise( vAt * vData.xy * 1.8 + vec2( uTime * 0.13, -uTime * 0.09 ) + vData.w );
    float hot = vData.z * ( 1.0 - 0.5 * dot( vAt, vAt ) ) * ( 0.35 + 0.45 * h.x + 0.5 * patches )
      * ( 0.72 + 0.28 * sin( uTime * ( 1.2 + 1.6 * h.y ) + h.x * 6.2832 ) );
    hot = max( hot, 0.0 );
    // The cracks glow, wider where it is hotter; a lump glows through only
    // in the hottest patches, from its edges in.
    float crack = 1.0 - smoothstep( 0.0, 0.06 + 0.16 * hot, f2 - f1 );
    float lump = 1.0 - smoothstep( 0.05, 0.55, f1 );
    float through = smoothstep( 0.5, 0.85, patches ) * ( 1.0 - 0.7 * lump );
    // Charcoal, lit by the sky: a lump's top catches more.
    vec3 sky = ambientLightColor;
    #if NUM_HEMI_LIGHTS > 0
      sky += hemisphereLights[ 0 ].skyColor * 0.8;
    #endif
    #if NUM_DIR_LIGHTS > 0
      sky += directionalLights[ 0 ].color * 0.35;
    #endif
    vec3 coal = vec3( 0.03, 0.027, 0.025 ) * ( 0.5 + 0.8 * lump ) * sky;
    float heat = hot * max( crack, through * 0.8 );
    light = coal + fireColour( heat ) * smoothstep( 0.0, 0.1, heat ) * ( 0.5 + 1.5 * heat );
    cover = there * ( 0.6 + 0.4 * lump );
    light *= cover;
  } else if ( vMode == 1 ) {
    // A tongue: round at the root, pointed at the tip, torn by noise that
    // runs up it; it thins and breaks up as it rises.
    float life = vData.x;
    float seed = vData.y;
    float x = vAt.x;
    float y = vAt.y;
    float n1 = fireNoise( vec2( x * 1.4 + seed, y * 2.0 - life * 3.0 + seed ) );
    float n2 = fireNoise( vec2( x * 3.2 - seed, y * 4.5 - life * 6.0 ) );
    float n = n1 * 0.6 + n2 * 0.4;
    x += ( ( n1 - 0.5 ) * 1.1 + ( n2 - 0.5 ) * 0.5 ) * y;
    float width = sqrt( clamp( y * 7.0, 0.0, 1.0 ) ) * pow( 1.0 - y, 1.1 ) * mix( 1.0, 0.55, life );
    float d = abs( x ) / max( width, 1e-3 );
    float body = 1.0 - smoothstep( 0.35, 1.0, d );
    // Torn into licks from the tip down as it lives.
    body *= smoothstep( 0.0, 0.25, n + 0.55 - 0.8 * life - 0.65 * y );
    body *= smoothstep( 0.0, 0.12, life );
    if ( body <= 0.004 ) discard;
    // Never white alone: the core is where tongues overlap.
    float heat = body * ( 1.0 - d * 0.6 ) * pow( 1.0 - y, 1.2 ) * ( 1.0 - 0.5 * life ) * 0.95;
    light = fireColour( heat ) * ( 0.45 + 1.1 * heat ) * body;
    cover = body * mix( 0.4, 0.12, heat );
  } else {
    float a = 1.0 - smoothstep( 0.2, 1.0, length( vAt ) );
    light = vec3( 2.0, 0.85, 0.25 ) * a;
    cover = a * 0.2;
  }
  light *= vAlpha;
  cover *= vAlpha;
  #ifdef DEPTH
    // Only the bed and the thick of the tongues hide what is behind them.
    if ( vMode == 2 || ( cover < 0.5 && max( light.r, max( light.g, light.b ) ) < 0.35 ) ) discard;
    gl_FragColor = vec4( 0.0 );
    return;
  #endif
  // How strong the flames burn in this look (printLook.ts quiets them):
  // after the depth pass, which hides by what the fire is, not its look.
  float strength = 1.0;
  light *= strength;
  // Only the first pass covers what is behind.
  #ifdef OVER
    float covers = 0.0;
  #else
    float covers = cover;
  #endif
  if ( covers < 0.003 && max( light.r, max( light.g, light.b ) ) * SHARE < 0.003 ) discard;
  // Tone mapped and in the screen's colours as everything else is, then laid
  // over what is behind.
  gl_FragColor = vec4( light, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  vec3 shown = gl_FragColor.rgb;
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float hazed = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    #else
      float hazed = smoothstep( fogNear, fogFar, vFogDepth );
    #endif
    shown = mix( shown, fogColor * cover, hazed );
  #endif
  // This pass's share of the whole fire as the screen shows it: split after
  // the tone mapping, so that the passes add up to the fire drawn once.
  gl_FragColor = vec4( shown * SHARE, covers );
}`;
