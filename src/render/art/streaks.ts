/**
 * The streaks behind what is too quick for the eye: an arrow in flight, and
 * the end of a weapon as its blow comes down. Each is a ribbon over where the
 * thing has just been, worked out afresh each frame from the shot's moment or
 * the baked clip. Nothing is kept from the frame before, so a streak is as
 * long at any frame rate or game speed, and stands still in a paused game.
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {arrowAt, type Point} from '../arrows.ts';
import {fogged, type Fog} from '../fog.ts';
import {
  boneMatrixAt,
  type BakedClip,
  type BoneBake,
} from '../walker/bakeBones.ts';
import {LOOSE} from './archerClips.ts';

/** Quads along a ribbon, and the most ribbons drawn at once. */
const STEPS = 14;
const MOST = 384;
const VERTICES = (STEPS + 1) * 2;

/** A streak's colour: the light on steel, or on feathers. */
const PALE = new THREE.Color(0xfff6e0);

/** How much of an arrow's shot its streak goes back over, how wide the
 * streak is at its feathers, in metres, and how much of it is seen there. */
const ARROW_BACK = 0.09;
const ARROW_WIDE = 0.2;
const ARROW_ALPHA = 0.7;

/** Seconds of a blow its streak goes back over, and how much of it is seen
 * at the weapon. */
const BLOW_BACK = 0.12;
const BLOW_ALPHA = 0.75;
/** Metres a second at which a weapon's end begins to streak, and at which it
 * streaks in full: a guard, a wind-up and a recovery leave none. The quickest
 * wind-up is the spear's, swung up at 20; the blows that swing come down at 37
 * to 58 (soldierClips.ts). */
const BLOW_SLOW = 22;
const BLOW_QUICK = 36;
/** How far down the weapon from its end the streak reaches, in metres. */
const BLOW_DEEP = 0.6;

/** The end of a weapon and a place down it, in its bone's bind space. */
export interface WeaponEnd {
  bone: number;
  tip: THREE.Vector3;
  inner: THREE.Vector3;
}

/**
 * The end of the weapon that `clip` strikes with: of all that is bound to the
 * tool's bone, the end that the clip moves furthest. So it is the blade of a
 * sword, but the stock of a gun swung by its barrel. The tool's bone is the
 * last that a soldier's design adds (unitKit.ts).
 */
export function weaponEnd(
  geometry: THREE.BufferGeometry,
  bake: BoneBake,
  clip: BakedClip,
): WeaponEnd | null {
  const bone = bake.bones - 1;
  const position = geometry.getAttribute('position');
  const index = geometry.getAttribute('skinIndex');
  const weight = geometry.getAttribute('skinWeight');
  if (!position || !index || !weight) return null;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    if (index.getX(i) !== bone || weight.getX(i) < 1) continue;
    points.push(new THREE.Vector3().fromBufferAttribute(position, i));
  }
  if (points.length === 0) return null;
  const furthest = (from: THREE.Vector3): THREE.Vector3 =>
    points.reduce((a, b) =>
      b.distanceToSquared(from) > a.distanceToSquared(from) ? b : a,
    );
  // The two ends: the furthest from any point, and the furthest from that.
  const a = furthest(points[0]!);
  const b = furthest(a);
  const [tip, butt] =
    travel(bake, bone, clip, a) >= travel(bake, bone, clip, b)
      ? [a, b]
      : [b, a];
  const deep = Math.min(1, BLOW_DEEP / tip.distanceTo(butt));
  return {bone, tip, inner: tip.clone().lerp(butt, deep)};
}

const matrix = new THREE.Matrix4();

/** How far a clip takes a point of a bone, all told. */
function travel(
  bake: BoneBake,
  bone: number,
  clip: BakedClip,
  point: THREE.Vector3,
): number {
  const was = new THREE.Vector3();
  const is = new THREE.Vector3();
  let sum = 0;
  for (let f = 0; f <= clip.frames; f++) {
    boneMatrixAt(bake, bone, clip.start + f, matrix);
    is.copy(point).applyMatrix4(matrix);
    if (f > 0) sum += is.distanceTo(was);
    was.copy(is);
  }
  return sum;
}

/** Where a clip takes a weapon's end, row by row, in the body's space: the
 * tip and the place down it (x, y, z each), and the tip's speed there in
 * metres a second. */
export interface Swing {
  frames: number;
  /** Baked rows a second. */
  rate: number;
  path: Float32Array;
  speed: Float32Array;
}

export function swingOf(
  bake: BoneBake,
  clip: BakedClip,
  end: WeaponEnd,
): Swing {
  const rows = clip.frames + 1;
  const rate = clip.frames / clip.duration;
  const path = new Float32Array(rows * 6);
  const speed = new Float32Array(rows);
  const at = new THREE.Vector3();
  for (let f = 0; f < rows; f++) {
    boneMatrixAt(bake, end.bone, clip.start + f, matrix);
    at.copy(end.tip)
      .applyMatrix4(matrix)
      .toArray(path, f * 6);
    at.copy(end.inner)
      .applyMatrix4(matrix)
      .toArray(path, f * 6 + 3);
    if (f > 0) {
      const o = f * 6;
      speed[f] =
        rate *
        Math.hypot(
          path[o]! - path[o - 6]!,
          path[o + 1]! - path[o - 5]!,
          path[o + 2]! - path[o - 4]!,
        );
    }
  }
  return {frames: clip.frames, rate, path, speed};
}

/** Where the swing has one of its six numbers `row` rows in: straight from row
 * to row, as the weapon is drawn, or on a curve through them. A blow is only
 * two or three rows long, and straight its streak would have corners. */
export function onPath(
  {path, frames}: Swing,
  row: number,
  i: number,
  curved: boolean,
): number {
  const f = Math.min(frames - 1, Math.floor(row));
  const t = row - f;
  const at = (n: number): number =>
    path[Math.min(frames, Math.max(0, n)) * 6 + i]!;
  const b = at(f);
  const c = at(f + 1);
  if (!curved) return b + (c - b) * t;
  // Catmull and Rom's.
  const a = at(f - 1);
  const d = at(f + 2);
  return (
    b +
    (t / 2) *
      (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
  );
}

/** How much of its streak a weapon's end leaves at this speed. */
export const streaking = (speed: number): number =>
  THREE.MathUtils.smoothstep(speed, BLOW_SLOW, BLOW_QUICK);

export class Streaks {
  readonly mesh: THREE.Mesh;
  #position: THREE.BufferAttribute;
  #colour: THREE.BufferAttribute;
  #count = 0;
  #swings = new WeakMap<BakedClip, Swing | null>();
  #off = new Float32Array(6);
  #a = new THREE.Vector3();
  #b = new THREE.Vector3();

  constructor(fog: Fog) {
    const geometry = new THREE.BufferGeometry();
    const attribute = (size: number): THREE.BufferAttribute =>
      new THREE.BufferAttribute(
        new Float32Array(MOST * VERTICES * size),
        size,
      ).setUsage(THREE.DynamicDrawUsage);
    this.#position = attribute(3);
    this.#colour = attribute(4);
    geometry.setAttribute('position', this.#position);
    geometry.setAttribute('color', this.#colour);
    const index: number[] = [];
    for (let n = 0; n < MOST; n++) {
      for (let s = 0; s < STEPS; s++) {
        const v = n * VERTICES + s * 2;
        index.push(v, v + 1, v + 2, v + 2, v + 1, v + 3);
      }
    }
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(
      geometry,
      fogged(
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
        fog,
      ),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
  }

  /** Ribbons drawn this frame. */
  get count(): number {
    return this.#count;
  }

  begin(): void {
    this.#count = 0;
  }

  end(): void {
    const n = this.#count;
    this.mesh.visible = n > 0;
    this.mesh.geometry.setDrawRange(0, n * STEPS * 6);
    if (n === 0) return;
    for (const a of [this.#position, this.#colour]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * VERTICES * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Behind an arrow `length` tiles long, `moment` of the way through its
   * shot, from its feathers back: one ribbon lying flat and one on edge, so
   * that one is seen from any side. */
  arrow(from: Point, to: Point, moment: number, length: number): void {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const flat = Math.hypot(dx, dz) || 1;
    const far = Math.hypot(dx, to.y - from.y, dz) || 1;
    // When its head was where its feathers are.
    const feathers = moment - (length / far) * (1 - LOOSE);
    const half = ARROW_WIDE / METRES_PER_TILE / 2;
    for (const upright of [false, true]) {
      if (this.#count >= MOST) return;
      let last: Point | null = null;
      for (let s = 0; s <= STEPS; s++) {
        const u = s / STEPS;
        // Back to the bow, and no further.
        const at: Point | undefined =
          arrowAt(from, to, feathers - ARROW_BACK * u)?.at ?? last ?? undefined;
        if (!at) return;
        last = at;
        const w = half * (1 - u);
        const x = upright ? 0 : (-dz / flat) * w;
        const y = upright ? w : 0;
        const z = upright ? 0 : (dx / flat) * w;
        this.#a.set(at.x + x, at.y + y, at.z + z);
        this.#b.set(at.x - x, at.y - y, at.z - z);
        const alpha = ARROW_ALPHA * (1 - u);
        this.#across(s, alpha, alpha);
      }
      this.#count++;
    }
  }

  /**
   * Behind a weapon `phase` of the way through `clip`, a blow of whoever
   * stands at `body`; `much` is how much of the clip is drawn, and not of
   * one fading out.
   */
  blow(
    geometry: THREE.BufferGeometry,
    bake: BoneBake,
    clip: BakedClip,
    phase: number,
    body: THREE.Matrix4,
    much: number,
  ): void {
    const swing = this.#swing(geometry, bake, clip);
    if (!swing || much <= 0 || this.#count >= MOST) return;
    const now = (phase - Math.floor(phase)) * swing.frames;
    // Never back into the blow before.
    const oldest = Math.max(0, now - BLOW_BACK * swing.rate);
    // Most of a fight is guard and wind-up, and there it ends.
    let quickest = 0;
    for (let f = Math.ceil(oldest); f <= Math.ceil(now); f++) {
      quickest = Math.max(quickest, swing.speed[f]!);
    }
    if (streaking(quickest) === 0) return;
    // Along the curve, but starting from the weapon as it is drawn.
    const off = this.#off;
    for (let i = 0; i < 6; i++) {
      off[i] = onPath(swing, now, i, false) - onPath(swing, now, i, true);
    }
    for (let s = 0; s <= STEPS; s++) {
      const left = 1 - s / STEPS;
      const row = oldest + (now - oldest) * left;
      const on = (i: number): number =>
        onPath(swing, row, i, true) + off[i]! * left;
      this.#a.set(on(0), on(1), on(2)).applyMatrix4(body);
      this.#b.set(on(3), on(4), on(5)).applyMatrix4(body);
      const quick = streaking(swing.speed[Math.ceil(row)]!);
      this.#across(s, BLOW_ALPHA * much * left * quick, 0);
    }
    this.#count++;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  #swing(
    geometry: THREE.BufferGeometry,
    bake: BoneBake,
    clip: BakedClip,
  ): Swing | null {
    let found = this.#swings.get(clip);
    if (found === undefined) {
      const end = weaponEnd(geometry, bake, clip);
      found = end && swingOf(bake, clip, end);
      this.#swings.set(clip, found);
    }
    return found;
  }

  /** The two edges of the ribbon being made, from #a to #b, at step `s`. */
  #across(s: number, a: number, b: number): void {
    const v = this.#count * VERTICES + s * 2;
    this.#position.setXYZ(v, this.#a.x, this.#a.y, this.#a.z);
    this.#position.setXYZ(v + 1, this.#b.x, this.#b.y, this.#b.z);
    this.#colour.setXYZW(v, PALE.r, PALE.g, PALE.b, a);
    this.#colour.setXYZW(v + 1, PALE.r, PALE.g, PALE.b, b);
  }
}
