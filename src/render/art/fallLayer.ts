/**
 * Petals and leaves coming down from the trees that shed them, near the
 * camera only. A fixed pool of points (FALL_POINTS, however big the map or
 * thick the wood): each is given a tree standing within reach of the camera's
 * target and falls from its crown on a loop, swaying, the loop and the sway
 * both read off the game clock so that a paused game holds them still. The
 * year decides how many are on the way (the tree's own curve, seasonLook.ts),
 * and their colour is the colour the tree wears, so cherries drop pink and
 * white petals, maples red and ginkgos gold. The points move on the graphics
 * chip: a frame costs a uniform and, when the camera has moved a few tiles, a
 * rewrite of the sources, which allocates nothing.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../../protocol/messages.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import type {Fog} from '../fog.ts';
import {heightAt} from '../heights.ts';
import {Kind, SPREAD} from '../seasonLook.ts';
import {nodesAt} from './landscapePlan.ts';
import type {SeasonUniforms} from './seasonShader.ts';

/** The most points ever drawn. */
export const FALL_POINTS = 720;
/** The most trees that feed them, and how far from the camera's target
 * (tiles) they are looked for. */
const SOURCES = 120;
const REACH = 17;
/** The most trees looked at in one pass. */
const TREE_CAP = 2048;
/** How far the target moves, in tiles, before the sources are picked again. */
const MOVE = 2.5;

/** Where a tree sheds, in the tiles of a crown: its height range over the
 * ground and its spread. */
const CROWN_LOW = 0.45;
const CROWN_HIGH = 0.9;
const CROWN_RADIUS = 0.45;

const VERTEX = /* glsl */ `
uniform highp sampler2D uSeasonTable;
uniform float uYear;
uniform float uTime;
uniform float uPixels;
attribute vec4 aSrc;     // x, z, crown height over the ground, the ground
attribute vec4 aSelf;    // kind, the tree's moment, and two of the point's own
attribute vec4 aOwn;     // four more
varying vec3 vColour;
varying float vAlpha;
varying float vSpin;
vec4 seasonRow( int kind, int r, float phase ) {
  float x = fract( phase ) * ${96}.0;
  float f = fract( x );
  int i0 = int( floor( x ) ) % ${96};
  int i1 = ( i0 + 1 ) % ${96};
  int row = kind * 3 + r;
  return mix(
    texelFetch( uSeasonTable, ivec2( i0, row ), 0 ),
    texelFetch( uSeasonTable, ivec2( i1, row ), 0 ),
    f );
}
void main() {
  int kind = int( aSelf.x + 0.5 );
  float phase = uYear + ( aSelf.y - 0.5 ) * ${SPREAD.toFixed(4)};
  float rate = seasonRow( kind, 2, phase ).z;
  // Each point's loop: how long it takes to come down, and where in it.
  float life = 5.0 + aOwn.x * 5.0;
  float t = fract( uTime / life + aOwn.y );
  float on = step( aOwn.z, rate );
  vec4 look = seasonRow( kind, 0, phase );
  vec4 other = seasonRow( kind, 1, phase );
  vColour = mix( look.rgb, other.rgb, step( aOwn.w, other.a ) ) * 1.35;
  float sway = sin( t * 9.0 + aOwn.y * 40.0 );
  float wind = t * ( 0.8 + aOwn.x );
  vec3 at = vec3(
    aSrc.x + ( aOwn.w - 0.5 ) * ${(CROWN_RADIUS * 2).toFixed(2)} + sway * 0.18 + wind,
    aSrc.w + 0.02 + aSrc.z * ( 1.0 - t * t * 0.6 - t * 0.4 ),
    aSrc.y + ( aOwn.y - 0.5 ) * ${(CROWN_RADIUS * 2).toFixed(2)} + cos( t * 7.0 + aOwn.w * 30.0 ) * 0.18 + wind * 0.4 );
  // Settling on the ground in its last moments, and fading there.
  at.y = max( at.y, aSrc.w + 0.012 );
  vAlpha = on * smoothstep( 0.0, 0.08, t ) * ( 1.0 - smoothstep( 0.9, 1.0, t ) );
  vSpin = t * 6.0 * ( aOwn.x - 0.4 ) + aOwn.w * 6.0;
  vec4 view = viewMatrix * vec4( at, 1.0 );
  gl_Position = projectionMatrix * view;
  // A petal is about three centimetres across; drawn some three times that,
  // so as to be seen from where the camera is.
  gl_PointSize = uPixels * projectionMatrix[1][1] / max( -view.z, 0.1 ) * ( 0.7 + aOwn.x * 0.6 ) * on;
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vColour;
varying float vAlpha;
varying float vSpin;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float s = sin( vSpin );
  float k = cos( vSpin );
  c = vec2( k * c.x - s * c.y, s * c.x + k * c.y );
  // A little oval, turning as it falls.
  float d = length( c * vec2( 1.0, 1.9 ) );
  float a = smoothstep( 0.5, 0.32, d ) * vAlpha;
  if ( a < 0.02 ) discard;
  gl_FragColor = vec4( vColour * ( 0.8 + 0.4 * c.x ), a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class FallLayer {
  readonly points: THREE.Points;
  #map: MapSnapshot;
  #fog: Fog;
  #src: Float32Array;
  #self: Float32Array;
  #uniforms: Record<string, {value: unknown}>;
  /** Where the sources were last picked, and whether the world has changed
   * since. */
  #from = new THREE.Vector2(Infinity, Infinity);
  #dirty = true;
  #size = new THREE.Vector2();
  #count = 0;

  constructor(map: MapSnapshot, fog: Fog, season: SeasonUniforms) {
    this.#map = map;
    this.#fog = fog;
    const geometry = new THREE.BufferGeometry();
    const own = new Float32Array(FALL_POINTS * 4);
    // Fixed numbers for each point: the same ones in every game.
    for (let i = 0; i < own.length; i++) {
      own[i] =
        ((i + 1) * [0.7548777, 0.5698403, 0.4301597, 0.6180339][i % 4]!) % 1;
    }
    this.#src = new Float32Array(FALL_POINTS * 4);
    this.#self = new Float32Array(FALL_POINTS * 4);
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(FALL_POINTS * 3), 3),
    );
    geometry.setAttribute(
      'aSrc',
      new THREE.BufferAttribute(this.#src, 4).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute(
      'aSelf',
      new THREE.BufferAttribute(this.#self, 4).setUsage(THREE.DynamicDrawUsage),
    );
    geometry.setAttribute('aOwn', new THREE.BufferAttribute(own, 4));
    this.#uniforms = {
      uSeasonTable: season.uSeasonTable,
      uYear: season.uYear,
      uTime: {value: 0},
      uPixels: {value: 600},
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.#uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 40;
    this.points.visible = false;
    this.points.onBeforeRender = renderer => {
      renderer.getDrawingBufferSize(this.#size);
      // A point's size in pixels is its size in the world times this over
      // its distance: the drawing buffer's height is the view's, at 1.
      (this.#uniforms['uPixels'] as {value: number}).value =
        this.#size.y * 0.5 * 0.1;
    };
  }

  /** The world has changed: trees were felled, planted or the map is new. */
  touch(): void {
    this.#dirty = true;
  }

  frame(nowMs: number, x: number, z: number, shedding: boolean): void {
    this.points.visible = shedding && this.#count > 0;
    (this.#uniforms['uTime'] as {value: number}).value = nowMs / 1000;
    if (!shedding) return;
    if (!this.#dirty && Math.hypot(x - this.#from.x, z - this.#from.y) < MOVE) {
      return;
    }
    this.#pick(x, z);
    this.points.visible = this.#count > 0;
  }

  /** Give the points to the trees about (x, z) that shed. */
  #pick(x: number, z: number): void {
    this.#dirty = false;
    this.#from.set(x, z);
    const map = this.#map;
    const x0 = Math.max(0, Math.floor(x - REACH));
    const x1 = Math.min(map.size - 1, Math.ceil(x + REACH));
    const z0 = Math.max(0, Math.floor(z - REACH));
    const z1 = Math.min(map.size - 1, Math.ceil(z + REACH));
    // Every so many trees, if there are more than there are sources.
    const trees = this.#trees;
    let found = 0;
    for (let ty = z0; ty <= z1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const idx = ty * map.size + tx;
        if (map.node[idx] !== Node.tree) continue;
        if (!this.#fog.hasSeen(tx, ty)) continue;
        if (Math.hypot(tx + 0.5 - x, ty + 0.5 - z) > REACH) continue;
        trees[found++ % TREE_CAP] = idx;
      }
    }
    const count = Math.min(found, TREE_CAP);
    let sources = 0;
    const stride = Math.max(1, Math.ceil(count / SOURCES));
    for (let i = 0; i < count && sources < SOURCES; i += stride) {
      for (const tree of nodesAt(map, trees[i]!)) {
        const season = tree.season;
        if (!season || season.kind === Kind.evergreen) continue;
        if (season.kind >= Kind.fern) continue;
        if (tree.scale < 0.8) continue;
        this.#sources[sources * 6] = tree.x;
        this.#sources[sources * 6 + 1] = tree.z;
        this.#sources[sources * 6 + 2] =
          tree.scale * (CROWN_LOW + (CROWN_HIGH - CROWN_LOW) * 0.5);
        this.#sources[sources * 6 + 3] = heightAt(map, tree.x, tree.z);
        this.#sources[sources * 6 + 4] = season.kind;
        this.#sources[sources * 6 + 5] = season.turn;
        sources++;
        if (sources >= SOURCES) break;
      }
    }
    this.#count = sources === 0 ? 0 : FALL_POINTS;
    for (let p = 0; p < FALL_POINTS; p++) {
      const s = sources === 0 ? 0 : (p % sources) * 6;
      for (let k = 0; k < 4; k++) this.#src[p * 4 + k] = this.#sources[s + k]!;
      this.#self[p * 4] = this.#sources[s + 4]!;
      this.#self[p * 4 + 1] = this.#sources[s + 5]!;
    }
    for (const name of ['aSrc', 'aSelf']) {
      this.points.geometry.getAttribute(name).needsUpdate = true;
    }
    this.points.geometry.setDrawRange(0, this.#count);
  }

  #trees = new Int32Array(TREE_CAP);
  #sources = new Float32Array(SOURCES * 6);

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
