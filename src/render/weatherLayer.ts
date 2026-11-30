/**
 * The weather as seen: rain on a rain day and heavier under a typhoon,
 * falling snow in winter, and a ring on the ground where a typhoon is coming
 * down. The drops fill a box that goes with the camera.
 */
import * as THREE from 'three';
import type {MapView} from '../sim/map.ts';
import type {Weather} from '../sim/systems/weather.ts';
import {heightAt} from './heights.ts';

const DROPS = 1400;
const FLAKES = 900;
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
  #winter = false;
  #rain: THREE.LineSegments;
  #snow: THREE.Points;
  #ring: THREE.Mesh;
  #ringKey = '';
  #rainSeeds = scatter(DROPS);
  #snowSeeds = scatter(FLAKES);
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
    this.#snow = new THREE.Points(
      falling(FLAKES),
      new THREE.PointsMaterial({
        color: 0xf4f8ff,
        size: 3,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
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

  setWinter(winter: boolean): void {
    this.#winter = winter;
  }

  /** Move the drops about the camera's target. Returns how dark the day is
   * under the weather there, 0..1. */
  frame(nowMs: number, dt: number, x: number, z: number): number {
    const storm = this.#weather.typhoon;
    const under =
      storm !== null &&
      storm.raging &&
      Math.hypot(x - storm.x, z - storm.y) < storm.radius + 8;
    const raining = this.#weather.rain || under;
    this.#rain.visible = raining;
    this.#snow.visible = this.#winter;
    const floor = heightAt(this.#map, x, z);
    if (raining) this.#pour(nowMs, x, floor, z, under);
    if (this.#winter) this.#drift(nowMs, x, floor, z);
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

  #drift(nowMs: number, x: number, floor: number, z: number): void {
    const position = this.#snow.geometry.getAttribute('position');
    const array = position.array as Float32Array;
    const seeds = this.#snowSeeds;
    const span = REACH * 2;
    for (let i = 0; i < FLAKES; i++) {
      const sway = Math.sin(nowMs / 900 + i) * 0.3;
      array[i * 3] = x - REACH + wrap(seeds[i * 3]! * span - x + sway, span);
      array[i * 3 + 1] =
        floor + wrap(seeds[i * 3 + 1]! * HEIGHT - nowMs * 0.0013, HEIGHT);
      array[i * 3 + 2] = z - REACH + wrap(seeds[i * 3 + 2]! * span - z, span);
    }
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
