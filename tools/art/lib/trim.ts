/**
 * Cutting loose parts off a piece. Several of the pack's pieces are one mesh
 * made of parts that share no corner: the carrying pole's bar, cords and tubs
 * are such parts.
 */
import * as THREE from 'three';

/** Corners closer than this, in metres, are one. */
const WELD = 0.0005;

/**
 * The geometry without the loose parts that nowhere reach above one height, or
 * nowhere below another. The new geometry shares the old one's vertices, which
 * stay as they were.
 */
export function partsWithin(
  geometry: THREE.BufferGeometry,
  {above = -Infinity, below = Infinity}: {above?: number; below?: number},
): THREE.BufferGeometry {
  if (geometry.groups.length > 1) {
    throw new Error('cannot trim a piece of several materials');
  }
  const position = geometry.getAttribute('position');
  const index = geometry.index
    ? Array.from(geometry.index.array)
    : Array.from({length: position.count}, (_, i) => i);
  // Which part each vertex belongs to: a union-find over shared places.
  const parent: number[] = [];
  const at = new Map<string, number>();
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const join = (a: number, b: number): void => {
    parent[find(a)] = find(b);
  };
  for (let i = 0; i < position.count; i++) {
    parent[i] = i;
    const key = [position.getX(i), position.getY(i), position.getZ(i)]
      .map(n => Math.round(n / WELD))
      .join();
    const first = at.get(key);
    if (first === undefined) at.set(key, i);
    else join(i, first);
  }
  for (let t = 0; t < index.length; t += 3) {
    join(index[t]!, index[t + 1]!);
    join(index[t]!, index[t + 2]!);
  }
  const high = new Set<number>();
  const low = new Set<number>();
  for (const i of index) {
    if (position.getY(i) > above) high.add(find(i));
    if (position.getY(i) < below) low.add(find(i));
  }
  const kept: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const part = find(index[t]!);
    if (high.has(part) && low.has(part)) {
      kept.push(index[t]!, index[t + 1]!, index[t + 2]!);
    }
  }
  const trimmed = geometry.clone();
  trimmed.clearGroups();
  trimmed.setIndex(kept);
  return trimmed;
}
