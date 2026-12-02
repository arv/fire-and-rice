/**
 * The weather as seen: rain on a rain day and heavier under a typhoon,
 * falling snow in winter, and a ring on the ground where a typhoon is coming
 * down. The drops fill a box that goes with the camera.
 *
 * The snow is all on the graphics chip: each flake is a point with fixed
 * seeds, and the vertex shader works out where it is from the game's clock
 * (so it stands still while the game is paused), drifting on a slow wind,
 * swaying, and wrapped into a box about the camera's target that reaches up
 * past the camera. Most flakes are small; a few are large, and those that
 * pass near the camera are big, soft and faint. Each is a soft disc lit like
 * a little ball, white on the sun's side and a cool blue-grey on the other,
 * so that it shows on snow as well as on dark water.
 */
import * as THREE from 'three';
import type {MapView} from '../sim/map.ts';
import type {Weather} from '../sim/systems/weather.ts';
import {heightAt} from './heights.ts';

const DROPS = 1400;
/** As many as can fall: how hard it snows shows a share of them. */
const FLAKES = 8000;
/** The box the drops fall through, in tiles: half its width, and its height. */
const REACH = 24;
const HEIGHT = 14;
const RING_SEGMENTS = 160;
const RING_WIDTH = 0.5;

/** A fixed scatter of points through a unit box. */
function scatter(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) {
    // The fractions of multiples of irrationals fill a box evenly.
    out[i] = ((i + 1) * [0.7548777, 0.5698403, 0.4301597][i % 3]!) % 1;
  }
  return out;
}

/** Where along its fall, and about the camera, a coordinate wraps to. */
function wrap(v: number, span: number): number {
  return ((v % span) + span) % span;
}

export class WeatherLayer {
  readonly group = new THREE.Group();
  #map: MapView;
  #weather: Weather = {rain: false, typhoon: null};
  #rain: THREE.LineSegments;
  #snow: THREE.Points;
  #ring: THREE.Mesh;
  #ringKey = '';
  #rainSeeds = scatter(DROPS);
  #flakes: SnowUniforms;
  /** How dark the storm makes the day, eased, 0..1. */
  #gloom = 0;

  constructor(map: MapView) {
    this.#map = map;
    const falling = (n: number): THREE.BufferGeometry => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(
          THREE.DynamicDrawUsage,
        ),
      );
      return geometry;
    };
    this.#rain = new THREE.LineSegments(
      falling(DROPS * 2),
      new THREE.LineBasicMaterial({
        color: 0xcfe2f6,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    this.#flakes = {
      uTime: {value: 0},
      uCentre: {value: new THREE.Vector3()},
      uBox: {value: new THREE.Vector2(REACH, HEIGHT)},
      uFall: {value: 0},
      uScale: {value: 1},
      uLight: {value: 1},
    };
    this.#snow = new THREE.Points(snowflakes(), snowMaterial(this.#flakes));
    this.#ring = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0xff8a48,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    for (const thing of [this.#rain, this.#snow, this.#ring]) {
      thing.frustumCulled = false;
      thing.visible = false;
      this.group.add(thing);
    }
  }

  set(weather: Weather): void {
    this.#weather = weather;
    const storm = weather.typhoon;
    const key = storm ? `${storm.x},${storm.y},${storm.radius}` : '';
    if (storm && key !== this.#ringKey) this.#drape(storm);
    this.#ringKey = key;
    this.#ring.visible = storm !== null;
  }

  /** How hard it snows, 0..1 (seasonLook.ts, `snowfall`). */
  setSnowfall(amount: number): void {
    this.#flakes.uFall.value = amount;
  }

  /** Move the drops about the camera's target. Returns how dark the day is
   * under the weather there, 0..1. */
  frame(
    nowMs: number,
    dt: number,
    x: number,
    z: number,
    camera: THREE.PerspectiveCamera,
    pixelsHigh: number,
  ): number {
    const storm = this.#weather.typhoon;
    const under =
      storm !== null &&
      storm.raging &&
      Math.hypot(x - storm.x, z - storm.y) < storm.radius + 8;
    const raining = this.#weather.rain || under;
    this.#rain.visible = raining;
    const floor = heightAt(this.#map, x, z);
    if (raining) this.#pour(nowMs, x, floor, z, under);
    this.#snow.visible = this.#flakes.uFall.value > 0.001;
    if (this.#snow.visible) {
      // The box reaches out as far as the view does, and up past the camera,
      // so that flakes pass close by it.
      const above = camera.position.y - floor;
      const reach = Math.max(10, above * 1.1);
      const f = this.#flakes;
      f.uTime.value = (nowMs / 1000) % 3600;
      // Over the ground in view and the air between it and the camera.
      f.uCentre.value.set(
        x + (camera.position.x - x) * 0.4,
        floor - 0.5,
        z + (camera.position.z - z) * 0.4,
      );
      f.uBox.value.set(reach, above + 3);
      // Pixels a thing one tile across covers at a distance of one tile.
      f.uScale.value =
        pixelsHigh / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
      f.uLight.value = 1 - 0.35 * this.#gloom;
    }
    if (storm) {
      (this.#ring.material as THREE.MeshBasicMaterial).opacity =
        0.6 + 0.3 * Math.sin(nowMs / 220);
    }
    const wanted = under ? 1 : this.#weather.rain ? 0.45 : 0;
    this.#gloom += (wanted - this.#gloom) * Math.min(1, dt * 1.5);
    return this.#gloom;
  }

  dispose(): void {
    for (const thing of [this.#rain, this.#snow, this.#ring]) {
      thing.geometry.dispose();
      (thing.material as THREE.Material).dispose();
    }
  }

  #pour(
    nowMs: number,
    x: number,
    floor: number,
    z: number,
    heavy: boolean,
  ): void {
    const position = this.#rain.geometry.getAttribute('position');
    const array = position.array as Float32Array;
    const seeds = this.#rainSeeds;
    const slant = heavy ? 0.5 : 0.12;
    const drops = heavy ? DROPS : DROPS / 2;
    const length = heavy ? 0.9 : 0.5;
    const span = REACH * 2;
    for (let i = 0; i < drops; i++) {
      // Fixed in the world, and wrapped into the box about the camera.
      const dx = x - REACH + wrap(seeds[i * 3]! * span - x, span);
      const dz = z - REACH + wrap(seeds[i * 3 + 2]! * span - z, span);
      const y =
        floor + wrap(seeds[i * 3 + 1]! * HEIGHT - nowMs * 0.016, HEIGHT);
      array.set([dx, y, dz, dx + slant * length, y + length, dz], i * 6);
    }
    this.#rain.geometry.setDrawRange(0, drops * 2);
    position.needsUpdate = true;
  }

  /** Lay the ring over the ground. */
  #drape(storm: {x: number; y: number; radius: number}): void {
    const cx = storm.x + 0.5;
    const cz = storm.y + 0.5;
    const edge = this.#map.size - 0.01;
    const points: number[] = [];
    const at = (turn: number, radius: number): [number, number, number] => {
      const x = Math.max(0, Math.min(edge, cx + Math.cos(turn) * radius));
      const z = Math.max(0, Math.min(edge, cz + Math.sin(turn) * radius));
      return [x, Math.max(0, heightAt(this.#map, x, z)) + 0.12, z];
    };
    for (let i = 0; i < RING_SEGMENTS; i++) {
      const a = (i / RING_SEGMENTS) * Math.PI * 2;
      const b = ((i + 1) / RING_SEGMENTS) * Math.PI * 2;
      const inner = storm.radius - RING_WIDTH;
      points.push(
        ...at(a, inner),
        ...at(a, storm.radius),
        ...at(b, storm.radius),
        ...at(a, inner),
        ...at(b, storm.radius),
        ...at(b, inner),
      );
    }
    this.#ring.geometry.dispose();
    this.#ring.geometry = new THREE.BufferGeometry();
    this.#ring.geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(points, 3),
    );
  }
}

interface SnowUniforms {
  /** The game's clock, in seconds, kept small. */
  uTime: {value: number};
  /** The middle of the box's floor. */
  uCentre: {value: THREE.Vector3};
  /** Half the box's width, and its height. */
  uBox: {value: THREE.Vector2};
  /** How hard it snows, 0..1: the share of the flakes drawn. */
  uFall: {value: number};
  uScale: {value: number};
  /** The day's light on the flakes: dimmer under a storm. */
  uLight: {value: number};
}

/** Each flake's seeds: where in the box it starts (x, y, z) and a fourth
 * that picks how big it is, how fast it falls and sways, and whether it is
 * drawn in a lighter fall. */
function snowflakes(): THREE.BufferGeometry {
  const seeds = new Float32Array(FLAKES * 4);
  for (let i = 0; i < FLAKES * 4; i++) {
    seeds[i] =
      ((i + 1) * [0.7548777, 0.5698403, 0.4301597, 0.6180339][i % 4]!) % 1;
  }
  const geometry = new THREE.BufferGeometry();
  // three wants a position; the shader makes its own from the seeds.
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(FLAKES * 3), 3),
  );
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  return geometry;
}

const SNOW_VERTEX = /* glsl */ `
uniform float uTime;
uniform vec3 uCentre;
uniform vec2 uBox;
uniform float uFall;
uniform float uScale;
attribute vec4 aSeed;
varying float vAlpha;
varying float vSoft;
float flakeHash( float n ) { return fract( sin( n * 91.3458 ) * 47453.5453 ); }
void main() {
  float own = flakeHash( aSeed.w * 311.7 + aSeed.x * 17.1 );
  float size = flakeHash( aSeed.w * 157.3 + aSeed.z * 5.3 );
  // Mostly small, a few large: in tiles across.
  float across = mix( 0.06, 0.13, size * size ) + step( 0.95, size ) * 0.1;
  float span = uBox.x * 2.0;
  // A slow wind from the west, gusting, and each flake swaying on its own.
  float t = uTime;
  vec2 wind = vec2( 0.45, 0.16 ) * t + vec2( 2.2, 1.1 ) * sin( t * 0.09 + vec2( 0.0, 1.7 ) );
  float speed = mix( 0.55, 0.95, size );
  float turn = t * mix( 0.8, 1.6, own ) + own * 40.0;
  vec2 sway = vec2( sin( turn ), cos( turn * 0.83 ) ) * mix( 0.12, 0.35, own );
  vec3 p;
  p.xz = mod( aSeed.xz * span + wind + sway - uCentre.xz + uBox.x, span ) - uBox.x;
  p.y = mod( aSeed.y * uBox.y - t * speed, uBox.y );
  // Fades in at the top of the box, and out at its floor and sides.
  float edge = max( abs( p.x ), abs( p.z ) ) / uBox.x;
  float fade = ( 1.0 - smoothstep( 0.75, 1.0, edge ) )
    * smoothstep( 0.0, 1.5, p.y ) * ( 1.0 - smoothstep( uBox.y - 2.5, uBox.y, p.y ) );
  p += uCentre;
  vec4 view = viewMatrix * vec4( p, 1.0 );
  float deep = -view.z;
  // And near the camera, where it would fill the screen.
  fade *= smoothstep( 1.0, 3.0, deep );
  // A lighter fall draws fewer.
  fade *= step( own, uFall );
  gl_Position = projectionMatrix * view;
  float pixels = across * uScale / max( deep, 0.1 );
  // However far off, a flake is a dot, not nothing.
  gl_PointSize = fade > 0.0 ? clamp( pixels, 2.0, 110.0 ) : 0.0;
  // A large one near the camera is out of focus: softer, and fainter.
  vSoft = clamp( ( pixels - 6.0 ) / 40.0, 0.0, 1.0 );
  vAlpha = fade * mix( 1.0, 0.45, vSoft ) * min( 1.0, pixels / 2.0 );
  if ( fade <= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`;

const SNOW_FRAGMENT = /* glsl */ `
uniform float uLight;
varying float vAlpha;
varying float vSoft;
void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r = length( d );
  float disc = 1.0 - smoothstep( mix( 0.45, 0.0, vSoft ), 1.0, r );
  if ( disc <= 0.01 ) discard;
  // Lit like a little ball, from the sun's side (up and to the left on the
  // screen): white there, a cool blue-grey in its shade.
  float lit = clamp( 0.5 - dot( d, vec2( 0.6, -0.55 ) ) * 0.7, 0.0, 1.0 );
  vec3 shade = vec3( 0.42, 0.5, 0.64 );
  vec3 colour = mix( shade, vec3( 1.0, 1.0, 1.02 ), mix( lit, 0.85, vSoft ) ) * uLight;
  gl_FragColor = vec4( colour, disc * vAlpha );
  #include <colorspace_fragment>
}`;

function snowMaterial(uniforms: SnowUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: uniforms as unknown as Record<string, THREE.IUniform>,
    vertexShader: SNOW_VERTEX,
    fragmentShader: SNOW_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
}
