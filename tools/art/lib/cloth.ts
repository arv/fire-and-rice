/**
 * Making soft, painted things in code for people to wear: a sheet of
 * triangles that smooths its own normals, carries a colour at each vertex and
 * follows the skeleton, and tubes laid round a body.
 */
import * as THREE from 'three';
import {Painting, random, rgb} from '../../../src/render/paintKit.ts';
import {glazed, surfaceMaterial} from './surfaces.ts';

/** How much of each bone a vertex follows: pairs of a bone's index and a
 * weight, four at most. */
export type Weights = readonly (readonly [bone: number, weight: number])[];

export interface Point {
  at: THREE.Vector3;
  colour: THREE.Color;
  weights: Weights;
  /** Where it is in the painting; worked out from its place if left out. */
  uv?: readonly [number, number];
}

/** Edges sharper than this stay edges. */
const CREASE = Math.cos((62 * Math.PI) / 180);
/** The painting repeats this many times a metre. */
const REPEATS = 1.7;

/** The four strongest, summing to 1. */
export function settled(weights: Weights): Weights {
  const sum = new Map<number, number>();
  for (const [bone, w] of weights) sum.set(bone, (sum.get(bone) ?? 0) + w);
  const most = [...sum].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const total = most.reduce((t, [, w]) => t + w, 0) || 1;
  return most.map(([bone, w]) => [bone, w / total] as const);
}

export function mixWeights(a: Weights, b: Weights, t: number): Weights {
  return settled([
    ...a.map(([bone, w]) => [bone, w * (1 - t)] as const),
    ...b.map(([bone, w]) => [bone, w * t] as const),
  ]);
}

export class Sheet {
  #corners: Point[] = [];

  get empty(): boolean {
    return this.#corners.length === 0;
  }

  triangle(a: Point, b: Point, c: Point): void {
    this.#corners.push(a, b, c);
  }

  /** Four corners, counter-clockwise as seen. */
  quad(a: Point, b: Point, c: Point, d: Point): void {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  /** Rows of points, each joined to the next. Seen from the side on which a
   * row runs to the right and the next row lies above it. */
  rows(rows: readonly (readonly Point[])[], round = false): void {
    for (let r = 0; r + 1 < rows.length; r++) {
      const low = rows[r]!;
      const high = rows[r + 1]!;
      const n = low.length;
      for (let i = 0; i < (round ? n : n - 1); i++) {
        const j = (i + 1) % n;
        this.quad(low[i]!, low[j]!, high[j]!, high[i]!);
      }
    }
  }

  /** The sheet as skinned geometry, smooth but for its sharp edges. */
  geometry(): THREE.BufferGeometry {
    const corners = this.#corners;
    const faces: THREE.Vector3[] = [];
    const around = new Map<string, number[]>();
    const keyOf = ({at}: Point): string =>
      `${Math.round(at.x * 2e3)},${Math.round(at.y * 2e3)},${Math.round(at.z * 2e3)}`;
    const keys = corners.map(keyOf);
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    for (let f = 0; f * 3 < corners.length; f++) {
      const [a, b, c] = [0, 1, 2].map(k => corners[f * 3 + k]!.at);
      ab.subVectors(b!, a!);
      ac.subVectors(c!, a!);
      // As long as the face is big, so that big faces count for more.
      faces.push(new THREE.Vector3().crossVectors(ab, ac));
      for (let k = 0; k < 3; k++) {
        const key = keys[f * 3 + k]!;
        const list = around.get(key);
        if (list) list.push(f);
        else around.set(key, [f]);
      }
    }
    const units = faces.map(f => f.clone().normalize());
    const made = new Map<string, number>();
    const position: number[] = [];
    const normal: number[] = [];
    const uv: number[] = [];
    const colour: number[] = [];
    const skinIndex: number[] = [];
    const skinWeight: number[] = [];
    const index: number[] = [];
    const n = new THREE.Vector3();
    corners.forEach((corner, i) => {
      const f = Math.floor(i / 3);
      n.set(0, 0, 0);
      for (const other of around.get(keys[i]!)!) {
        if (units[other]!.dot(units[f]!) > CREASE) n.add(faces[other]!);
      }
      n.normalize();
      const {at, colour: c, weights} = corner;
      const [u, v] = corner.uv ?? [
        (Math.abs(n.x) > 0.7 ? at.z : at.x) * REPEATS,
        (Math.abs(n.y) > 0.7 ? at.z : at.y) * REPEATS,
      ];
      const key = [
        keys[i],
        ...[n.x, n.y, n.z, u, v, c.r, c.g, c.b].map(x => x.toFixed(2)),
      ].join();
      let vertex = made.get(key);
      if (vertex === undefined) {
        vertex = position.length / 3;
        made.set(key, vertex);
        position.push(at.x, at.y, at.z);
        normal.push(n.x, n.y, n.z);
        uv.push(u, v);
        colour.push(c.r, c.g, c.b);
        for (let k = 0; k < 4; k++) {
          skinIndex.push(weights[k]?.[0] ?? 0);
          skinWeight.push(weights[k]?.[1] ?? 0);
        }
      }
      index.push(vertex);
    });
    const geometry = new THREE.BufferGeometry();
    const set = (name: string, values: number[], size: number): void => {
      geometry.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(values), size),
      );
    };
    set('position', position, 3);
    set('normal', normal, 3);
    set('uv', uv, 2);
    set('color', colour, 3);
    geometry.setAttribute(
      'skinIndex',
      new THREE.BufferAttribute(new Uint16Array(skinIndex), 4),
    );
    set('skinWeight', skinWeight, 4);
    geometry.setIndex(index);
    return geometry;
  }
}

let woven: THREE.DataTexture | null = null;

/** Homespun, as light and dark to go over a colour: brush strokes along the
 * hang of it, the weave, and rubbed patches. */
export function homespun(): THREE.DataTexture {
  if (woven) return woven;
  const next = random(23);
  const size = 256;
  const art = new Painting(size, {base: rgb(0xd6d2ca), wraps: true});
  const at = (): number => next() * size;
  for (let i = 0; i < 60; i++) {
    const tone = rgb(next() < 0.5 ? 0x9d978c : 0xffffff);
    art.blot(at(), at(), 12 + next() * 30, tone, 0.28);
  }
  for (let i = 0; i < 420; i++) {
    const x = at();
    const y = at();
    const tone = rgb(next() < 0.55 ? 0xa39d92 : 0xfffcf2);
    const long = 16 + next() * 46;
    art.blade(
      x,
      y,
      x + (next() - 0.5) * 8,
      y + long,
      2.6,
      0.8,
      tone,
      tone,
      0.34,
    );
  }
  for (let y = 0; y < size; y += 4) {
    const tone = rgb(0x8f897e);
    art.blade(0, y, size, y, 1, 1, tone, tone, 0.12);
  }
  woven = art.texture();
  woven.name = 'homespun';
  return woven;
}

export type Stuff = 'skin' | 'cloth' | 'lacquer' | 'straw';

const stuffs = new Map<Stuff, THREE.Material>();

/** What a sheet is made of: its vertices colour it. */
export function stuff(of: Stuff): THREE.Material {
  let material = stuffs.get(of);
  if (!material) {
    const map =
      of === 'cloth'
        ? homespun()
        : of === 'straw'
          ? (surfaceMaterial('straw', true) as THREE.MeshLambertMaterial).map
          : of === 'lacquer'
            ? glazed()
            : null;
    material = new THREE.MeshLambertMaterial({vertexColors: true, map});
    stuffs.set(of, material);
  }
  return material;
}
