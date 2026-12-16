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
  /** A plainer shape that throws its shadow in its place. Such a design
   * takes none: it would stand in that shape's shade. */
  caster?: THREE.BufferGeometry | undefined;
  /** Each one takes a colour of its own. */
  tinted?: boolean;
  /** What draws the caster into the shadow map, if it is to read the
   * instance's colour (a tree's shadow thins as its leaves fall). */
  casterDepth?: THREE.Material | undefined;
  /** Whether shadows fall on it, when not as `shadow` says. */
  receives?: boolean;
}

const STRIDE = 19;
const WHITE = new THREE.Color(0xffffff);

/** What a caster is drawn with, which casts and is never seen: three paints
 * the shadow map its own way. */
const unseen = new THREE.MeshBasicMaterial();

interface Pool {
  mesh: Instances;
  caster: Instances | null;
}

interface Chunk {
  /** By design: STRIDE numbers for each thing, its matrix and its tint. */
  matrices: Map<string, number[]>;
  bounds: THREE.Sphere;
  low: number;
  high: number;
}

export class Chunked {
  readonly group = new THREE.Group();
  readonly across: number;
  #size: number;
  /** How many tiles a chunk is across. */
  #chunk: number;
  #pools = new Map<string, Pool>();
  #chunks: Chunk[] = [];
  #shown: number[] = [];
  #dirty = true;

  constructor(
    size: number,
    designs: ReadonlyMap<string, Design>,
    /** How many tiles a chunk is across: smaller for what is drawn only
     * near the camera, so that less of it is drawn past its reach. */
    chunk = CHUNK,
  ) {
    this.#size = size;
    this.#chunk = chunk;
    this.across = Math.ceil(size / this.#chunk);
    for (const [key, design] of designs) {
      const mesh = new Instances(design.geometry, design.material, {
        capacity: 32,
        shadows: design.shadow && !design.caster,
        depth: design.depth,
        colours: design.tinted ?? false,
        receives: design.receives ?? (design.shadow && !design.caster),
      });
      this.group.add(mesh.object);
      let caster: Instances | null = null;
      if (design.caster) {
        caster = new Instances(design.caster, unseen, {
          capacity: 32,
          receives: false,
          castOnly: true,
          colours: design.casterDepth !== undefined && (design.tinted ?? false),
          depth: design.casterDepth,
        });
        this.group.add(caster.object);
      }
      this.#pools.set(key, {mesh, caster});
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
    return ((y / this.#chunk) | 0) * this.across + ((x / this.#chunk) | 0);
  }

  /** The tiles of a chunk. */
  *tiles(chunk: number): Generator<number> {
    const x0 = (chunk % this.across) * this.#chunk;
    const y0 = ((chunk / this.across) | 0) * this.#chunk;
    for (let y = y0; y < Math.min(this.#size, y0 + this.#chunk); y++) {
      for (let x = x0; x < Math.min(this.#size, x0 + this.#chunk); x++) {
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

  add(
    chunk: number,
    key: string,
    matrix: THREE.Matrix4,
    tint: THREE.Color = WHITE,
  ): void {
    const c = this.#chunks[chunk]!;
    let list = c.matrices.get(key);
    if (!list) c.matrices.set(key, (list = []));
    list.push(...matrix.elements, tint.r, tint.g, tint.b);
    const y = matrix.elements[13]!;
    c.low = Math.min(c.low, y);
    c.high = Math.max(c.high, y);
  }

  /** After the last `add` to a chunk. */
  close(chunk: number): void {
    const c = this.#chunks[chunk]!;
    if (c.matrices.size === 0) return;
    const x = ((chunk % this.across) + 0.5) * this.#chunk;
    const z = (((chunk / this.across) | 0) + 0.5) * this.#chunk;
    const rise = c.high - c.low + TALL;
    c.bounds.center.set(x, c.low + rise / 2, z);
    c.bounds.radius = Math.hypot(this.#chunk * Math.SQRT1_2, rise / 2) + MARGIN;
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
    const tint = new THREE.Color();
    for (const [key, {mesh, caster}] of this.#pools) {
      mesh.begin();
      caster?.begin();
      for (const i of shown) {
        const list = this.#chunks[i]!.matrices.get(key);
        if (!list) continue;
        for (let at = 0; at < list.length; at += STRIDE) {
          matrix.fromArray(list, at);
          mesh.add(matrix, tint.fromArray(list, at + 16));
          caster?.add(matrix, tint);
        }
      }
      mesh.end();
      caster?.end();
    }
  }

  /** The chunks in view, as of the last `show`. */
  get shown(): readonly number[] {
    return this.#shown;
  }

  /** How many of a design the meshes hold now. */
  drawn(key: string): number {
    return this.#pools.get(key)?.mesh.count ?? 0;
  }

  /** The geometry is someone else's. */
  dispose(): void {
    for (const {mesh, caster} of this.#pools.values()) {
      mesh.release();
      caster?.release();
    }
    this.#pools.clear();
  }
}
