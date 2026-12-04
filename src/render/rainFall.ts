/**
 * Rain as seen: thin streaks that fall through the air between the camera and
 * the ground, slanting with the wind, and where they land a small splash on
 * the ground or a ring spreading on open water and flooded paddies. A rain
 * day brings it on over a few seconds and takes it off again. Inside a
 * raging typhoon's circle, and only there, it pours harder, falls faster and
 * is driven slantwise round the eye; the shaders ask, for each drop, how far
 * inside the circle it is. How much of the view the circle covers is what
 * darkens the day under it (`stormInView`).
 *
 * It is all on the graphics chip, with no work a drop on the processor. The
 * world is cut into cells, `CELL` tiles across and `CELL_HIGH` high, each
 * with the same number of drops at places its own (a hash of the drop's
 * number and the cell's), so that a drop is fixed in the world whatever the
 * camera does. Each frame the processor lists the cells the camera sees, and
 * the vertex shader puts each drop where the fall and the wind have carried
 * it, wrapped within its cell, and draws it as a streak as long as it moves
 * in a glimpse, a little wider than a pixel and fainter the thinner it would
 * be. The fall and the drift are summed on the game's clock, so the rain
 * stands still while the game is paused and keeps the game's pace.
 *
 * The splashes are cells on the ground, each with drops that land at a fresh
 * place every so often; the ground's own height picture (groundHeights.ts)
 * says how high, and whether it is under the water, and a picture of the
 * paddies' standing water whether it is in a paddy.
 */
import * as THREE from 'three';
import {
  PADDY_PLOTS,
  PADDY_WATER,
} from '../../tools/art/designs/buildings/ricePaddy.ts';
import {fromOutline} from '../../tools/art/lib/outline.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {footprintOf} from '../sim/footprint.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Crop from '../sim/ids/cropStageEnum.ts';
import type {Weather} from '../sim/systems/weather.ts';
import {GROUND_AT} from './art/artMaterial.ts';
import {groundHeightUniforms} from './groundHeights.ts';
import {heightRange, WATER_SURFACE} from './heights.ts';
import {angleTurn} from './piles.ts';
import type {ViewWorld} from './viewApi.ts';

/** A cell of the air, in tiles: across, and high. */
const CELL = 12;
const CELL_HIGH = 8;
/** Drops in a cell of air, in the heaviest rain. */
const DROPS = 960;
/** Drops that land in a cell of ground, each about once a second, in the
 * heaviest rain. */
const SPLASHES = 2500;
/** Splashes further from the camera than this, in tiles, are too small to
 * see, and are not drawn. */
const SPLASH_REACH = 34;
/** As many cells as the camera can see, of air and of ground. */
const MAX_CELLS = 160;
const MAX_GROUND = 48;
/** How much of the drops a rain day brings; a typhoon brings them all. */
const RAIN_DAY = 0.75;
/** Seconds of game time for the rain to come on in full, and to stop. */
const COME = 6;
const GO = 5;
/** How fast the drops fall, tiles a second (a tile is 4 m): in a shower,
 * and under a typhoon. */
const FALL = 3.4;
const STORM_FALL = 5.4;
/** The wind under a typhoon, tiles a second, round its eye and into it. */
const STORM_ROUND = 4.2;
const STORM_IN = 1.3;
/** How far a storm's drop is blown in its fall, in tiles at most either way
 * of its place: the cells drawn reach this far past the view. */
const STORM_BLOWN = 6;
/** The circle's edge is soft over this many tiles either way. */
const STORM_EDGE = 3;
/** Points across the view, either way, tried for how much of it the storm
 * covers. */
const VIEW_SAMPLES = 7;
/** The paddies' picture: texels a tile. */
const PADDY_TEXELS = 4;
/** How often to look again at which paddies stand in water while it rains,
 * in milliseconds. */
const PADDY_LOOK_MS = 2000;

interface RainUniforms {
  [name: string]: THREE.IUniform;
  /** The cells to draw this frame: the near-bottom corner of each. */
  uCells: {value: Float32Array};
  uGround: {value: Float32Array};
  /** How far the drops have fallen, and drifted, in tiles, wrapped. */
  uFall: {value: number};
  uDrift: {value: THREE.Vector2};
  uWind: {value: THREE.Vector2};
  /** And how far the storm's drops have fallen. */
  uStormFall: {value: number};
  /** The game's clock, in seconds, kept small. */
  uTime: {value: number};
  /** How hard it rains, 0..1: the share of the drops drawn. */
  uAmount: {value: number};
  /** A raging typhoon's middle (x, z) and radius, in tiles, and how far it
   * has come on, 0..1. */
  uEye: {value: THREE.Vector3};
  uStorm: {value: number};
  /** Pixels a thing one tile across covers at a depth of one tile, and the
   * size of the picture in pixels. */
  uPixels: {value: number};
  uViewport: {value: THREE.Vector2};
  /** How high the camera is over the lowest ground: what is near it. */
  uHigh: {value: number};
  uPaddies: {value: THREE.DataTexture};
}

export class RainFall {
  readonly group = new THREE.Group();
  #world: ViewWorld;
  #weather: Weather = {rain: false, typhoon: null};
  #u: RainUniforms;
  #streaks: THREE.Mesh;
  #splashes: THREE.Mesh;
  /** How hard it rains on a rain day, and how far a typhoon has come on,
   * eased, 0..1. */
  #amount = 0;
  #storm = 0;
  #stormInView = 0;
  #paddiesAt = -Infinity;
  #low: number;
  #high: number;
  #frame = -1;
  #frustum = new THREE.Frustum();
  #matrix = new THREE.Matrix4();
  #box = new THREE.Box3();
  #corner = new THREE.Vector3();

  constructor(world: ViewWorld) {
    this.#world = world;
    const {size} = world.map;
    const side = size * PADDY_TEXELS;
    const paddies = new THREE.DataTexture(
      new Uint8Array(side * side),
      side,
      side,
      THREE.RedFormat,
      THREE.UnsignedByteType,
    );
    paddies.magFilter = paddies.minFilter = THREE.NearestFilter;
    paddies.needsUpdate = true;
    ({low: this.#low, high: this.#high} = heightRange(world.map));
    this.#u = {
      uCells: {value: new Float32Array(MAX_CELLS * 3)},
      uGround: {value: new Float32Array(MAX_GROUND * 2)},
      uFall: {value: 0},
      uDrift: {value: new THREE.Vector2()},
      uWind: {value: new THREE.Vector2()},
      uStormFall: {value: 0},
      uTime: {value: 0},
      uAmount: {value: 0},
      uEye: {value: new THREE.Vector3()},
      uStorm: {value: 0},
      uPixels: {value: 1},
      uViewport: {value: new THREE.Vector2(1, 1)},
      uHigh: {value: 1},
      uPaddies: {value: paddies},
    };
    const look = (
      renderer: THREE.WebGLRenderer,
      _scene: THREE.Scene,
      camera: THREE.Camera,
    ): void => this.#look(renderer, camera as THREE.PerspectiveCamera);
    this.#streaks = new THREE.Mesh(
      quad(),
      material(this.#u, STREAK_VERTEX, STREAK_FRAGMENT),
    );
    this.#splashes = new THREE.Mesh(
      quad(),
      material(this.#u, SPLASH_VERTEX, SPLASH_FRAGMENT),
    );
    for (const mesh of [this.#streaks, this.#splashes]) {
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.onBeforeRender = look;
      this.group.add(mesh);
    }
    // After the water, which is drawn late.
    this.#splashes.renderOrder = 2;
    this.#streaks.renderOrder = 3;
  }

  set(weather: Weather): void {
    this.#weather = weather;
  }

  /** Whether it rains on the ground, 0 or 1: a rain day, or a typhoon
   * raging. */
  get raining(): number {
    const {rain, typhoon} = this.#weather;
    return rain || typhoon?.raging === true ? 1 : 0;
  }

  /** How much of the view lies under a raging typhoon, 0..1, as last
   * drawn: what darkens the day. */
  get stormInView(): number {
    return this.#stormInView;
  }

  /** Ease the rain on or off, and carry the drops on, by the game's clock. */
  frame(nowMs: number, dt: number): void {
    const {rain, typhoon} = this.#weather;
    const raging = typhoon?.raging === true;
    if (typhoon) {
      this.#u.uEye.value.set(typhoon.x + 0.5, typhoon.y + 0.5, typhoon.radius);
    }
    this.#amount += THREE.MathUtils.clamp(
      (rain ? RAIN_DAY : 0) - this.#amount,
      -dt / GO,
      dt / COME,
    );
    this.#storm += THREE.MathUtils.clamp(
      (raging ? 1 : 0) - this.#storm,
      -dt / 3,
      dt / 3,
    );
    const on = this.#amount > 0.002 || this.#storm > 0.002;
    this.#streaks.visible = this.#splashes.visible = on;
    if (!on) {
      this.#stormInView = 0;
      return;
    }
    if (nowMs - this.#paddiesAt > PADDY_LOOK_MS || nowMs < this.#paddiesAt) {
      this.#paddiesAt = nowMs;
      this.#lookAtPaddies();
    }
    const u = this.#u;
    const t = nowMs / 1000;
    // A shower's wind from the west, gusting a little. (The storm's own is
    // the shaders', by where each drop is.)
    const gust = 1 + 0.35 * Math.sin(t * 0.31) * Math.sin(t * 0.17 + 1);
    u.uWind.value.set(0.55 * gust, 0.18 * gust);
    // Wrapped where every drop's own speed (sixteenths) comes round whole.
    const wrap = 16 * CELL_HIGH;
    u.uFall.value = (u.uFall.value + FALL * dt) % wrap;
    u.uStormFall.value = (u.uStormFall.value + STORM_FALL * dt) % wrap;
    const drift = u.uDrift.value;
    drift.x = (drift.x + u.uWind.value.x * dt) % CELL;
    drift.y = (drift.y + u.uWind.value.y * dt) % CELL;
    u.uTime.value = t % 3600;
    u.uAmount.value = this.#amount;
    u.uStorm.value = this.#storm;
  }

  dispose(): void {
    for (const mesh of [this.#streaks, this.#splashes]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.#u.uPaddies.value.dispose();
  }

  /** Which cells the camera sees, once a frame, as it is drawn. */
  #look(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const frame = renderer.info.render.frame;
    if (frame === this.#frame) return;
    this.#frame = frame;
    const u = this.#u;
    renderer.getDrawingBufferSize(u.uViewport.value);
    u.uPixels.value =
      (camera.projectionMatrix.elements[5]! * u.uViewport.value.y) / 2;
    this.#frustum.setFromProjectionMatrix(
      this.#matrix.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    // The ground the view's corners reach, at its lowest, and the camera.
    const eye = camera.position;
    u.uHigh.value = Math.max(1, eye.y - this.#low);
    let x0 = eye.x;
    let x1 = eye.x;
    let z0 = eye.z;
    let z1 = eye.z;
    for (const [cx, cy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      const ray = this.#corner.set(cx, cy, 0.5).unproject(camera).sub(eye);
      const reach = ray.y < -1e-3 ? (this.#low - eye.y) / ray.y : 200;
      x0 = Math.min(x0, eye.x + ray.x * reach);
      x1 = Math.max(x1, eye.x + ray.x * reach);
      z0 = Math.min(z0, eye.z + ray.z * reach);
      z1 = Math.max(z1, eye.z + ray.z * reach);
    }
    this.#stormInView = this.#storm > 0 ? this.#storm * this.#share(camera) : 0;
    // A storm's drops are blown in from past the view's edge.
    const margin = this.#storm > 0 ? STORM_BLOWN : 0;
    x0 -= margin;
    x1 += margin;
    z0 -= margin;
    z1 += margin;
    const box = this.#box;
    let cells = 0;
    let ground = 0;
    for (let cz = Math.floor(z0 / CELL); cz * CELL < z1; cz++) {
      for (let cx = Math.floor(x0 / CELL); cx * CELL < x1; cx++) {
        const x = cx * CELL;
        const z = cz * CELL;
        box.min.set(x, this.#low - 0.5, z);
        box.max.set(x + CELL, this.#high + 0.5, z + CELL);
        if (
          ground < MAX_GROUND &&
          box.distanceToPoint(eye) < SPLASH_REACH &&
          this.#frustum.intersectsBox(box)
        ) {
          u.uGround.value.set([x, z], ground++ * 2);
        }
        for (
          let cy = Math.floor(this.#low / CELL_HIGH);
          cy * CELL_HIGH < eye.y;
          cy++
        ) {
          const y = cy * CELL_HIGH;
          box.min.set(x - margin, y, z - margin);
          box.max.set(x + CELL + margin, y + CELL_HIGH, z + CELL + margin);
          if (cells < MAX_CELLS && this.#frustum.intersectsBox(box)) {
            u.uCells.value.set([x, y, z], cells++ * 3);
          }
        }
      }
    }
    (this.#streaks.geometry as THREE.InstancedBufferGeometry).instanceCount =
      cells * DROPS;
    (this.#splashes.geometry as THREE.InstancedBufferGeometry).instanceCount =
      ground * SPLASHES;
  }

  /** How much of the ground in view lies inside the typhoon's circle, 0..1,
   * from points spread over the view. */
  #share(camera: THREE.PerspectiveCamera): number {
    const eye = this.#u.uEye.value;
    const level = (this.#low + this.#high) / 2;
    const from = camera.position;
    let sum = 0;
    for (let j = 0; j < VIEW_SAMPLES; j++) {
      for (let i = 0; i < VIEW_SAMPLES; i++) {
        const ray = this.#corner
          .set(
            ((i + 0.5) / VIEW_SAMPLES) * 2 - 1,
            ((j + 0.5) / VIEW_SAMPLES) * 2 - 1,
            0.5,
          )
          .unproject(camera)
          .sub(from);
        if (ray.y > -1e-3) continue;
        const reach = (level - from.y) / ray.y;
        const d = Math.hypot(
          from.x + ray.x * reach - eye.x,
          from.z + ray.z * reach - eye.y,
        );
        sum +=
          1 -
          THREE.MathUtils.smoothstep(d, eye.z - STORM_EDGE, eye.z + STORM_EDGE);
      }
    }
    return sum / (VIEW_SAMPLES * VIEW_SAMPLES);
  }

  /** Paint where the paddies stand in water: built, and not yet ripe (it
   * rains in summer only, when a paddy is ripe once it is drained). */
  #lookAtPaddies(): void {
    const texture = this.#u.uPaddies.value;
    const data = texture.image.data as Uint8Array;
    const side = texture.image.width;
    data.fill(0);
    for (const b of this.#world.buildings.values()) {
      if (buildingDef(b.type).key !== 'ricePaddy') continue;
      if (b.state !== BuildingState.built || b.crop === Crop.ripe) continue;
      const f = footprintOf(b);
      const turn = angleTurn(b.angle);
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const mx = f.x + f.side / 2;
      const mz = f.y + f.side / 2;
      // A turned paddy reaches past its footprint's corners.
      const reach = f.side * 0.75;
      for (
        let ty = Math.max(0, Math.floor((mz - reach) * PADDY_TEXELS));
        ty < Math.min(side, Math.ceil((mz + reach) * PADDY_TEXELS));
        ty++
      ) {
        for (
          let tx = Math.max(0, Math.floor((mx - reach) * PADDY_TEXELS));
          tx < Math.min(side, Math.ceil((mx + reach) * PADDY_TEXELS));
          tx++
        ) {
          // Into the model's own metres (a tile is 4), turned back.
          const wx = ((tx + 0.5) / PADDY_TEXELS - mx) * 4;
          const wz = ((ty + 0.5) / PADDY_TEXELS - mz) * 4;
          const x = wx * cos - wz * sin;
          const z = wx * sin + wz * cos;
          if (PADDY_PLOTS.some(p => fromOutline(x, z, p.outline) < 0)) {
            data[ty * side + tx] = 255;
          }
        }
      }
    }
    texture.needsUpdate = true;
  }
}

/** Two triangles, from (-1, 0) to (1, 1); the shaders place them. */
function quad(): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = 0;
  return geometry;
}

function material(
  uniforms: RainUniforms,
  vertexShader: string,
  fragmentShader: string,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {...uniforms, ...groundHeightUniforms},
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
  });
}

/** A drop's or a splash's own numbers, 0..1, from its number and its cell. */
const HASH = /* glsl */ `
vec4 rainHash( int i, ivec3 cell ) {
  uvec4 v = uvec4( uint( i ), uvec3( cell ) );
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return vec4( v >> 8u ) / 16777216.0;
}`;

/** How much of the storm there is at a point on the map, 0..1, and its wind
 * there, tiles a second: round the eye, against the clock seen from above,
 * and into it. */
const STORM = /* glsl */ `
uniform vec3 uEye;
uniform float uStorm;
float stormAt( vec2 p ) {
  return uStorm * ( 1.0 - smoothstep( uEye.z - ${STORM_EDGE.toFixed(1)}, uEye.z + ${STORM_EDGE.toFixed(1)}, distance( p, uEye.xy ) ) );
}
vec2 stormWind( vec2 p ) {
  vec2 d = p - uEye.xy;
  float l = length( d );
  vec2 u = l > 0.01 ? d / l : vec2( 1.0, 0.0 );
  return vec2( u.y, -u.x ) * ${STORM_ROUND.toFixed(2)} - u * ${STORM_IN.toFixed(2)};
}`;

const STREAK_VERTEX = /* glsl */ `
uniform vec3 uCells[ ${MAX_CELLS} ];
uniform float uFall;
uniform float uStormFall;
uniform vec2 uDrift;
uniform vec2 uWind;
uniform float uAmount;
uniform float uPixels;
uniform vec2 uViewport;
uniform float uHigh;
varying float vAcross;
varying float vWidth;
varying float vAlong;
varying float vAlpha;
varying float vStorm;
${HASH}
${STORM}
void main() {
  int cell = gl_InstanceID / ${DROPS};
  vec3 origin = uCells[ cell ];
  vec4 r = rainHash( gl_InstanceID - cell * ${DROPS}, ivec3( floor( origin / vec3( ${CELL}.0, ${CELL_HIGH}.0, ${CELL}.0 ) + 0.5 ) ) );
  vec3 local = r.xyz * vec3( ${CELL}.0, ${CELL_HIGH}.0, ${CELL}.0 );
  local.xz = mod( local.xz + uDrift, ${CELL}.0 );
  vec2 place = origin.xz + local.xz;
  float storm = stormAt( place );
  // A lighter rain draws fewer; inside the storm, all of them.
  if ( r.w > max( uAmount, storm ) ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  // Each its own speed, in sixteenths of the fall's; in the storm, the more
  // of them the deeper in, the storm's faster fall.
  float speed = ( 13.0 + floor( fract( r.w * 97.0 ) * 7.0 ) ) / 16.0;
  bool driven = storm > fract( r.z * 31.0 );
  float fall = driven ? ${STORM_FALL.toFixed(2)} : ${FALL.toFixed(2)};
  local.y = mod( local.y - ( driven ? uStormFall : uFall ) * speed, ${CELL_HIGH}.0 );
  // Blown along by the storm's wind as it falls, past its place midway.
  vec2 wind = stormWind( place ) * storm;
  float down = fall * speed;
  vec3 head = origin + local;
  head.xz += wind * ( ${CELL_HIGH / 2}.0 - local.y ) / down;
  vec3 velocity = vec3( uWind.x + wind.x, -down, uWind.y + wind.y );
  // As far as it moves in a glimpse.
  vec3 tail = head - velocity * mix( 0.075, 0.055, storm );
  vec4 h = projectionMatrix * viewMatrix * vec4( head, 1.0 );
  vec4 t = projectionMatrix * viewMatrix * vec4( tail, 1.0 );
  float deep = h.w;
  // A drop is a few millimetres across, smeared: in pixels at its depth,
  // never under one (a thinner one is fainter instead).
  float pixels = mix( 0.012, 0.016, storm ) * uPixels / max( deep, 0.1 );
  vWidth = clamp( pixels, 1.0, 3.5 );
  float width = vWidth + 1.5;
  vec2 hs = h.xy / max( h.w, 0.01 ) * uViewport;
  vec2 ts = t.xy / max( t.w, 0.01 ) * uViewport;
  vec2 along = ts - hs;
  float run = length( along );
  vec2 dir = run > 1e-4 ? along / run : vec2( 0.0, 1.0 );
  // Turned so that the quad keeps its winding and faces the camera.
  vec2 side = vec2( dir.y, -dir.x );
  vec4 at = mix( h, t, position.y );
  at.xy += side * position.x * width / uViewport * at.w;
  // And a little past each end, for the soft ends.
  at.xy += dir * ( position.y * 2.0 - 1.0 ) * 0.75 / uViewport * at.w * 2.0;
  gl_Position = at;
  vAcross = position.x * width * 0.5;
  vAlong = position.y;
  // Faint where it is finer than a pixel,
  vStorm = storm;
  vAlpha = min( 1.0, pixels ) * mix( 0.62, 0.6, storm )
    // and out of focus close by the camera: fainter, and gone right by it.
    * smoothstep( 1.5, 3.5, deep ) * mix( 0.3, 1.0, smoothstep( 0.2, 0.75, deep / uHigh ) )
    // A streak that hardly moves on the screen (falling toward the camera)
    // is a dot: no brighter for that.
    * smoothstep( 1.0, 6.0, run * 0.5 + vWidth );
}`;

const STREAK_FRAGMENT = /* glsl */ `
varying float vStorm;
varying float vAcross;
varying float vWidth;
varying float vAlong;
varying float vAlpha;
void main() {
  float across = clamp( vWidth * 0.5 + 0.5 - abs( vAcross ), 0.0, 1.0 );
  // Brightest at its head, thinning to the tail.
  float along = smoothstep( 0.0, 0.12, 1.0 - vAlong ) * mix( 1.0, 0.35, vAlong );
  float a = across * along * vAlpha;
  if ( a < 0.004 ) discard;
  // The grey of the clouds caught in it, a little darker in a storm.
  vec3 colour = mix( vec3( 0.6, 0.64, 0.68 ), vec3( 0.54, 0.58, 0.63 ), vStorm );
  gl_FragColor = vec4( colour, a );
  #include <colorspace_fragment>
}`;

const SPLASH_VERTEX = /* glsl */ `
${GROUND_AT}
uniform vec2 uGround[ ${MAX_GROUND} ];
uniform float uTime;
uniform float uAmount;
uniform float uPixels;
uniform sampler2D uPaddies;
varying vec2 vAt;
varying float vRing;
varying float vLife;
varying float vAlpha;
${HASH}
${STORM}
void main() {
  int cell = gl_InstanceID / ${SPLASHES};
  int i = gl_InstanceID - cell * ${SPLASHES};
  vec2 origin = uGround[ cell ];
  ivec2 key = ivec2( floor( origin / ${CELL}.0 + 0.5 ) );
  vec4 r = rainHash( i, ivec3( key, 7 ) );
  // Each lands again every so often, at a new place each time.
  float period = mix( 0.55, 0.95, r.z );
  float beat = uTime / period + r.w * 37.0;
  float life = fract( beat );
  vec4 s = rainHash( i, ivec3( key, int( floor( beat ) ) ) );
  vec2 xz = origin + s.xy * ${CELL}.0;
  float storm = stormAt( xz );
  // A lighter rain lands fewer, and none lasts longer than a ring.
  if ( s.z > max( uAmount, storm ) || life > 0.8 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  float ground = groundAt( xz );
  ivec2 texel = clamp( ivec2( xz * ${PADDY_TEXELS}.0 ), ivec2( 0 ), textureSize( uPaddies, 0 ) - 1 );
  bool paddy = texelFetch( uPaddies, texel, 0 ).r > 0.5;
  bool water = ground < ${WATER_SURFACE.toFixed(4)};
  bool ring = water || paddy;
  // A little over the water, so as not to fight it for the same depth.
  float y = water ? ${(WATER_SURFACE + 0.01).toFixed(4)} : paddy ? ground + ${(PADDY_WATER / 4 + 0.01).toFixed(4)} : ground + 0.01;
  // A splash is over in a moment; a ring spreads for longer.
  float span = ring ? 0.8 : 0.3;
  float shown = life < span ? 1.0 : 0.0;
  float age = life / span;
  vec3 at = vec3( xz.x, y, xz.y );
  vec4 view = viewMatrix * vec4( at, 1.0 );
  float size;
  if ( ring ) {
    // Spreading out to a hand or two across, on the water.
    size = mix( 0.012, mix( 0.05, 0.07, storm ), sqrt( age ) ) * mix( 0.8, 1.2, s.w );
    view = viewMatrix * vec4( at + vec3( position.x, 0.0, 1.0 - position.y * 2.0 ) * size, 1.0 );
  } else {
    // A little crown thrown up off the ground, seen from the side.
    size = 0.03 * mix( 0.8, 1.2, s.w );
    view.xy += vec2( position.x, position.y * 1.6 ) * size;
  }
  gl_Position = projectionMatrix * view;
  float pixels = size * uPixels / max( -view.z, 0.1 );
  vAt = vec2( position.x, position.y * 2.0 - 1.0 );
  vRing = ring ? 1.0 : 0.0;
  vLife = age;
  // Too small to see is not drawn at all.
  vAlpha = shown * smoothstep( ring ? 0.8 : 1.2, ring ? 2.5 : 3.5, pixels ) * mix( 0.8, 1.0, storm );
  if ( vAlpha <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`;

const SPLASH_FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying float vRing;
varying float vLife;
varying float vAlpha;
void main() {
  float a;
  if ( vRing > 0.5 ) {
    float r = length( vAt );
    float edge = fwidth( r ) * 1.2 + 0.06;
    a = ( 1.0 - smoothstep( 0.0, edge, abs( r - 0.82 ) ) ) * ( 1.0 - vLife ) * ( 1.0 - vLife ) * 0.45;
  } else {
    // Up from the foot, then gone.
    vec2 p = vec2( vAt.x, vAt.y * 0.5 + 0.5 );
    float body = 1.0 - smoothstep( 0.2, 1.0, length( vec2( p.x, p.y * 1.4 - 0.1 ) ) );
    a = body * ( 1.0 - vLife * vLife ) * 0.5;
  }
  a *= vAlpha;
  if ( a < 0.004 ) discard;
  gl_FragColor = vec4( vec3( 0.76, 0.8, 0.84 ), a );
  #include <colorspace_fragment>
}`;
