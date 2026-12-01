/**
 * Thousands of still things, drawn with one instanced mesh a design and only
 * where the camera looks. The map is cut into square chunks, each of which
 * keeps the matrices of what stands in it; the meshes hold those of the
 * chunks in view, and are filled again only when that set or a chunk in it
 * changes.
 */
import * as THREE from 'three';
import {Instances} from '../instances.ts';

/** Tiles to a chunk's side. */
export const CHUNK = 12;

/** How far past the view a chunk still counts, so that a tree just outside
 * it casts its shadow in. */
const MARGIN = 2.5;
/** The tallest thing drawn, in tiles. */
const TALL = 2.5;

export interface Design {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  depth: THREE.Material | undefined;
  shadow: boolean;
}

interface Chunk {
  /** By design: sixteen numbers for each thing. */
  matrices: Map<string, number[]>;
  bounds: THREE.Sphere;
  low: number;
  high: number;
}

export class Chunked {
  readonly group = new THREE.Group();
  readonly across: number;
  #size: number;
  #pools = new Map<string, Instances>();
  #chunks: Chunk[] = [];
  #shown: number[] = [];
  #dirty = true;

  constructor(size: number, designs: ReadonlyMap<string, Design>) {
    this.#size = size;
    this.across = Math.ceil(size / CHUNK);
    for (const [key, design] of designs) {
      const pool = new Instances(design.geometry, design.material, {
        capacity: 32,
        shadows: design.shadow,
        depth: design.depth,
      });
      this.#pools.set(key, pool);
      this.group.add(pool.object);
    }
    for (let i = 0; i < this.across * this.across; i++) {
      this.#chunks.push({
        matrices: new Map(),
        bounds: new THREE.Sphere(),
        low: 0,
        high: 0,
      });
    }
  }

  chunkOf(idx: number): number {
    const x = idx % this.#size;
    const y = (idx / this.#size) | 0;
    return ((y / CHUNK) | 0) * this.across + ((x / CHUNK) | 0);
  }

  /** The tiles of a chunk. */
  *tiles(chunk: number): Generator<number> {
    const x0 = (chunk % this.across) * CHUNK;
    const y0 = ((chunk / this.across) | 0) * CHUNK;
    for (let y = y0; y < Math.min(this.#size, y0 + CHUNK); y++) {
      for (let x = x0; x < Math.min(this.#size, x0 + CHUNK); x++) {
        yield y * this.#size + x;
      }
    }
  }

  /** Empty a chunk, before filling it again with `add`. */
  clear(chunk: number): void {
    const c = this.#chunks[chunk]!;
    c.matrices.clear();
    c.low = Infinity;
    c.high = -Infinity;
    this.#dirty = true;
  }

  add(chunk: number, key: string, matrix: THREE.Matrix4): void {
    const c = this.#chunks[chunk]!;
    let list = c.matrices.get(key);
    if (!list) c.matrices.set(key, (list = []));
    list.push(...matrix.elements);
    const y = matrix.elements[13]!;
    c.low = Math.min(c.low, y);
    c.high = Math.max(c.high, y);
  }

  /** After the last `add` to a chunk. */
  close(chunk: number): void {
    const c = this.#chunks[chunk]!;
    if (c.matrices.size === 0) return;
    const x = ((chunk % this.across) + 0.5) * CHUNK;
    const z = (((chunk / this.across) | 0) + 0.5) * CHUNK;
    const rise = c.high - c.low + TALL;
    c.bounds.center.set(x, c.low + rise / 2, z);
    c.bounds.radius = Math.hypot(CHUNK * Math.SQRT1_2, rise / 2) + MARGIN;
  }

  /** Fill the meshes with what the camera can see, if that has changed. */
  show(frustum: THREE.Frustum): void {
    const shown: number[] = [];
    for (let i = 0; i < this.#chunks.length; i++) {
      const c = this.#chunks[i]!;
      if (c.matrices.size > 0 && frustum.intersectsSphere(c.bounds)) {
        shown.push(i);
      }
    }
    if (
      !this.#dirty &&
      shown.length === this.#shown.length &&
      shown.every((v, i) => v === this.#shown[i])
    ) {
      return;
    }
    this.#dirty = false;
    this.#shown = shown;
    const matrix = new THREE.Matrix4();
    for (const [key, pool] of this.#pools) {
      pool.begin();
      for (const i of shown) {
        const list = this.#chunks[i]!.matrices.get(key);
        if (!list) continue;
        for (let at = 0; at < list.length; at += 16) {
          pool.add(matrix.fromArray(list, at));
        }
      }
      pool.end();
    }
  }

  /** How many of a design the meshes hold now. */
  drawn(key: string): number {
    return this.#pools.get(key)?.count ?? 0;
  }

  /** The geometry is someone else's. */
  dispose(): void {
    for (const pool of this.#pools.values()) pool.release();
    this.#pools.clear();
  }
}
