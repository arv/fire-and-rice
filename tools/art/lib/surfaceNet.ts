/**
 * A smooth skin over a distance field: surface nets over a grid, thinned by
 * collapsing edges (quadric error) to a triangle budget, and drawn back onto
 * the field. For the horse's body (horseShape.ts), whose parts melt into one
 * another as no handful of tubes would.
 */
import type {Vec} from './horseRig.ts';

export type Field = (x: number, y: number, z: number) => number;

export interface Skin {
  /** x, y, z of each vertex. */
  positions: number[];
  /** Three vertices a triangle, wound to face outward. */
  indices: number[];
}

/** The outward direction of the field at a point. */
export function normalAt(
  field: Field,
  x: number,
  y: number,
  z: number,
): [number, number, number] {
  const h = 0.004;
  const dx = field(x + h, y, z) - field(x - h, y, z);
  const dy = field(x, y + h, z) - field(x, y - h, z);
  const dz = field(x, y, z + h) - field(x, y, z - h);
  const length = Math.hypot(dx, dy, dz) || 1;
  return [dx / length, dy / length, dz / length];
}

/** Cells along a side of the blocks the grid is sampled in. */
const BLOCK = 4;

function net(field: Field, min: Vec, max: Vec, cell: number): Skin {
  const n = [0, 1, 2].map(k => Math.ceil((max[k]! - min[k]!) / cell) + 1) as [
    number,
    number,
    number,
  ];
  const [nx, ny, nz] = n;
  const values = new Float32Array(nx * ny * nz);
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  // A block of the grid whose middle lies far from the skin has none of it in
  // it, and only its side of the skin matters: the middle's value will do.
  const clear = BLOCK * cell * 2.2;
  for (let c = 0; c < nz; c += BLOCK) {
    for (let b = 0; b < ny; b += BLOCK) {
      for (let a = 0; a < nx; a += BLOCK) {
        const half = (BLOCK - 1) / 2;
        const middle = field(
          min[0] + (a + half) * cell,
          min[1] + (b + half) * cell,
          min[2] + (c + half) * cell,
        );
        const far = Math.abs(middle) > clear;
        for (let k = c; k < Math.min(c + BLOCK, nz); k++) {
          for (let j = b; j < Math.min(b + BLOCK, ny); j++) {
            for (let i = a; i < Math.min(a + BLOCK, nx); i++) {
              values[at(i, j, k)] = far
                ? middle
                : field(
                    min[0] + i * cell,
                    min[1] + j * cell,
                    min[2] + k * cell,
                  );
            }
          }
        }
      }
    }
  }
  const positions: number[] = [];
  const cellVertex = new Int32Array(nx * ny * nz).fill(-1);
  for (let k = 0; k + 1 < nz; k++) {
    for (let j = 0; j + 1 < ny; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let count = 0;
        for (let axis = 0; axis < 3; axis++) {
          for (let a = 0; a < 2; a++) {
            for (let b = 0; b < 2; b++) {
              const p = [i, j, k];
              p[(axis + 1) % 3]! += a;
              p[(axis + 2) % 3]! += b;
              const q = [...p];
              q[axis]! += 1;
              const v = values[at(p[0]!, p[1]!, p[2]!)]!;
              const w = values[at(q[0]!, q[1]!, q[2]!)]!;
              if (v < 0 === w < 0) continue;
              const t = v / (v - w);
              sx += p[0]! + (q[0]! - p[0]!) * t;
              sy += p[1]! + (q[1]! - p[1]!) * t;
              sz += p[2]! + (q[2]! - p[2]!) * t;
              count++;
            }
          }
        }
        if (count === 0) continue;
        cellVertex[at(i, j, k)] = positions.length / 3;
        positions.push(
          min[0] + (sx / count) * cell,
          min[1] + (sy / count) * cell,
          min[2] + (sz / count) * cell,
        );
      }
    }
  }
  const indices: number[] = [];
  for (let k = 1; k + 1 < nz; k++) {
    for (let j = 1; j + 1 < ny; j++) {
      for (let i = 1; i + 1 < nx; i++) {
        const v = values[at(i, j, k)]!;
        for (let axis = 0; axis < 3; axis++) {
          const q = [i, j, k];
          q[axis]! += 1;
          const w = values[at(q[0]!, q[1]!, q[2]!)]!;
          if (v < 0 === w < 0) continue;
          // The four cells round this edge.
          const u = (axis + 1) % 3;
          const t = (axis + 2) % 3;
          const quad = [
            [1, 1],
            [0, 1],
            [0, 0],
            [1, 0],
          ].map(([a, b]) => {
            const p = [i, j, k];
            p[u]! -= a!;
            p[t]! -= b!;
            return cellVertex[at(p[0]!, p[1]!, p[2]!)]!;
          });
          if (quad.some(x => x < 0)) continue;
          if (v >= 0) quad.reverse();
          indices.push(quad[0]!, quad[1]!, quad[2]!);
          indices.push(quad[0]!, quad[2]!, quad[3]!);
        }
      }
    }
  }
  return {positions, indices};
}

/** The error of a point against the planes gathered so far: the upper half of
 * a symmetric 4 x 4. */
type Quadric = Float64Array;

function addPlane(
  q: Quadric,
  a: number,
  b: number,
  c: number,
  d: number,
  w: number,
): void {
  const terms = [
    a * a,
    a * b,
    a * c,
    a * d,
    b * b,
    b * c,
    b * d,
    c * c,
    c * d,
    d * d,
  ];
  for (let i = 0; i < 10; i++) q[i]! += terms[i]! * w;
}

function errorAt(q: Quadric, x: number, y: number, z: number): number {
  return (
    q[0]! * x * x +
    2 * q[1]! * x * y +
    2 * q[2]! * x * z +
    2 * q[3]! * x +
    q[4]! * y * y +
    2 * q[5]! * y * z +
    2 * q[6]! * y +
    q[7]! * z * z +
    2 * q[8]! * z +
    q[9]!
  );
}

interface Edge {
  cost: number;
  a: number;
  b: number;
  at: [number, number, number];
  /** The two vertices' changes when this was weighed; stale if they moved. */
  stamp: number;
}

class Heap {
  items: Edge[] = [];
  push(edge: Edge): void {
    const h = this.items;
    h.push(edge);
    let i = h.length - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (h[up]!.cost <= edge.cost) break;
      h[i] = h[up]!;
      i = up;
    }
    h[i] = edge;
  }
  pop(): Edge | undefined {
    const h = this.items;
    const top = h[0];
    const last = h.pop();
    if (!last || h.length === 0) return top;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= h.length) break;
      if (child + 1 < h.length && h[child + 1]!.cost < h[child]!.cost) child++;
      if (h[child]!.cost >= last.cost) break;
      h[i] = h[child]!;
      i = child;
    }
    h[i] = last;
    return top;
  }
}

/**
 * Collapses edges, cheapest first, until `target` triangles are left. A
 * higher `weight` at a place keeps more of them there.
 */
function thin(
  skin: Skin,
  target: number,
  weight: (x: number, y: number, z: number) => number,
): Skin {
  const p = [...skin.positions];
  const count = p.length / 3;
  const faces: (number[] | null)[] = [];
  const around: Set<number>[] = Array.from({length: count}, () => new Set());
  const quadrics: Quadric[] = Array.from(
    {length: count},
    () => new Float64Array(10),
  );
  const normalOf = (
    i: number,
    j: number,
    k: number,
    moved?: {a: number; b: number; at: readonly number[]},
  ): [number, number, number] => {
    const get = (v: number, c: number): number =>
      moved && (v === moved.a || v === moved.b) ? moved.at[c]! : p[v * 3 + c]!;
    const ux = get(j, 0) - get(i, 0);
    const uy = get(j, 1) - get(i, 1);
    const uz = get(j, 2) - get(i, 2);
    const vx = get(k, 0) - get(i, 0);
    const vy = get(k, 1) - get(i, 1);
    const vz = get(k, 2) - get(i, 2);
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  for (let t = 0; t < skin.indices.length; t += 3) {
    const f = skin.indices.slice(t, t + 3);
    const id = faces.push(f) - 1;
    const [i, j, k] = f as [number, number, number];
    const [nx, ny, nz] = normalOf(i, j, k);
    const length = Math.hypot(nx, ny, nz);
    for (const v of f) around[v]!.add(id);
    if (length < 1e-12) continue;
    const a = nx / length;
    const b = ny / length;
    const c = nz / length;
    const d = -(a * p[i * 3]! + b * p[i * 3 + 1]! + c * p[i * 3 + 2]!);
    const cx = (p[i * 3]! + p[j * 3]! + p[k * 3]!) / 3;
    const cy = (p[i * 3 + 1]! + p[j * 3 + 1]! + p[k * 3 + 1]!) / 3;
    const cz = (p[i * 3 + 2]! + p[j * 3 + 2]! + p[k * 3 + 2]!) / 3;
    const w = length * weight(cx, cy, cz);
    for (const v of f) addPlane(quadrics[v]!, a, b, c, d, w);
  }
  const stamps = new Int32Array(count);
  const heap = new Heap();
  const neighbours = (v: number): Set<number> => {
    const out = new Set<number>();
    for (const f of around[v]!) for (const u of faces[f]!) out.add(u);
    out.delete(v);
    return out;
  };
  const weigh = (a: number, b: number): void => {
    const q = new Float64Array(10);
    for (let i = 0; i < 10; i++) q[i] = quadrics[a]![i]! + quadrics[b]![i]!;
    const mid: [number, number, number] = [
      (p[a * 3]! + p[b * 3]!) / 2,
      (p[a * 3 + 1]! + p[b * 3 + 1]!) / 2,
      (p[a * 3 + 2]! + p[b * 3 + 2]!) / 2,
    ];
    const choices: [number, number, number][] = [
      mid,
      [p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!],
      [p[b * 3]!, p[b * 3 + 1]!, p[b * 3 + 2]!],
    ];
    let best = mid;
    let cost = Infinity;
    for (const c of choices) {
      const e = errorAt(q, ...c);
      if (e < cost) {
        cost = e;
        best = c;
      }
    }
    // Long edges cost a little more, so that no needle is made on the flat.
    const length = Math.hypot(
      p[a * 3]! - p[b * 3]!,
      p[a * 3 + 1]! - p[b * 3 + 1]!,
      p[a * 3 + 2]! - p[b * 3 + 2]!,
    );
    cost = Math.max(0, cost) + length ** 4 * 0.02 * weight(...mid);
    heap.push({cost, a, b, at: best, stamp: stamps[a]! + stamps[b]!});
  };
  for (let v = 0; v < count; v++) {
    for (const u of neighbours(v)) if (u > v) weigh(v, u);
  }
  let left = faces.length;
  while (left > target) {
    const edge = heap.pop();
    if (!edge) break;
    const {a, b, at} = edge;
    if (edge.stamp !== stamps[a]! + stamps[b]!) continue;
    if (around[a]!.size === 0 || around[b]!.size === 0) continue;
    const shared = [...around[a]!].filter(f => around[b]!.has(f));
    const nearA = neighbours(a);
    if (!nearA.has(b)) continue;
    const common = [...neighbours(b)].filter(u => nearA.has(u));
    // Collapsing anything else would pinch the surface.
    if (shared.length !== 2 || common.length !== 2) continue;
    let flips = false;
    for (const f of new Set([...around[a]!, ...around[b]!])) {
      if (shared.includes(f)) continue;
      const [i, j, k] = faces[f] as [number, number, number];
      const before = normalOf(i, j, k);
      const after = normalOf(i, j, k, {a, b, at});
      const dot =
        before[0] * after[0] + before[1] * after[1] + before[2] * after[2];
      if (dot <= 0.2 * Math.hypot(...before) * Math.hypot(...after)) {
        flips = true;
        break;
      }
    }
    if (flips) continue;
    for (const f of shared) {
      for (const v of faces[f]!) around[v]!.delete(f);
      faces[f] = null;
      left--;
    }
    for (const f of around[b]!) {
      faces[f] = faces[f]!.map(v => (v === b ? a : v));
      around[a]!.add(f);
    }
    around[b]!.clear();
    for (let c = 0; c < 3; c++) p[a * 3 + c] = at[c]!;
    for (let i = 0; i < 10; i++) quadrics[a]![i]! += quadrics[b]![i]!;
    stamps[a]!++;
    for (const u of neighbours(a)) weigh(a, u);
  }
  const renamed = new Map<number, number>();
  const positions: number[] = [];
  const indices: number[] = [];
  for (const f of faces) {
    if (!f) continue;
    for (const v of f) {
      let to = renamed.get(v);
      if (to === undefined) {
        to = positions.length / 3;
        renamed.set(v, to);
        positions.push(p[v * 3]!, p[v * 3 + 1]!, p[v * 3 + 2]!);
      }
      indices.push(to);
    }
  }
  return {positions, indices};
}

export interface SkinOptions {
  min: Vec;
  max: Vec;
  /** Size of a grid cell, in metres. */
  cell: number;
  triangles: number;
  weight?: (x: number, y: number, z: number) => number;
}

export function skinOver(field: Field, options: SkinOptions): Skin {
  const {min, max, cell, triangles, weight = () => 1} = options;
  const skin = thin(net(field, min, max, cell), triangles, weight);
  const p = skin.positions;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!;
    const y = p[i + 1]!;
    const z = p[i + 2]!;
    const d = field(x, y, z);
    const n = normalAt(field, x, y, z);
    p[i] = x - n[0] * d;
    p[i + 1] = y - n[1] * d;
    p[i + 2] = z - n[2] * d;
  }
  return skin;
}
