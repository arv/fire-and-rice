/**
 * The bulk of a building's model, read from its geometry: how high it stands
 * over each spot of its footprint. What is put up round a building as it is
 * built (scaffold.ts) is fitted to this, not to the footprint.
 */
import type * as THREE from 'three';

/** A grid of heights in metres about the model's middle, `cell` to a square,
 * row by row from the north-west. */
export interface Heights {
  cell: number;
  side: number;
  /** The highest the model reaches over each square; 0 where it is bare. */
  top: Float32Array;
}

/** West, east, north and south limits and the top, in metres. */
export interface Mass {
  west: number;
  east: number;
  north: number;
  south: number;
  top: number;
}

/** The heights of a model `half` metres to each side of its middle. */
export function heightsOf(
  geometry: THREE.BufferGeometry,
  half: number,
  cell = 0.2,
): Heights {
  const side = Math.ceil((half * 2) / cell);
  const top = new Float32Array(side * side);
  const position = geometry.getAttribute('position');
  const index = geometry.index!;
  const x = [0, 0, 0];
  const y = [0, 0, 0];
  const z = [0, 0, 0];
  for (let i = 0; i + 2 < index.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = index.getX(i + k);
      x[k] = (position.getX(v) + half) / cell;
      y[k] = position.getY(v);
      z[k] = (position.getZ(v) + half) / cell;
    }
    if (Math.max(y[0]!, y[1]!, y[2]!) <= 0) continue;
    const area =
      (x[1]! - x[0]!) * (z[2]! - z[0]!) - (x[2]! - x[0]!) * (z[1]! - z[0]!);
    // A wall seen from above is a line: it is as high as its top where its
    // corners are, which the squares under them take.
    if (Math.abs(area) < 1e-6) {
      for (let k = 0; k < 3; k++) {
        raise(top, side, Math.floor(x[k]!), Math.floor(z[k]!), y[k]!);
      }
      continue;
    }
    const west = Math.max(0, Math.floor(Math.min(x[0]!, x[1]!, x[2]!)));
    const east = Math.min(side - 1, Math.floor(Math.max(x[0]!, x[1]!, x[2]!)));
    const north = Math.max(0, Math.floor(Math.min(z[0]!, z[1]!, z[2]!)));
    const south = Math.min(side - 1, Math.floor(Math.max(z[0]!, z[1]!, z[2]!)));
    for (let row = north; row <= south; row++) {
      for (let column = west; column <= east; column++) {
        const px = column + 0.5;
        const pz = row + 0.5;
        const a =
          ((x[1]! - px) * (z[2]! - pz) - (x[2]! - px) * (z[1]! - pz)) / area;
        const b =
          ((x[2]! - px) * (z[0]! - pz) - (x[0]! - px) * (z[2]! - pz)) / area;
        const c = 1 - a - b;
        if (a < 0 || b < 0 || c < 0) continue;
        raise(top, side, column, row, a * y[0]! + b * y[1]! + c * y[2]!);
      }
    }
  }
  return {cell, side, top};
}

function raise(
  top: Float32Array,
  side: number,
  column: number,
  row: number,
  height: number,
): void {
  if (column < 0 || row < 0 || column >= side || row >= side) return;
  const at = row * side + column;
  if (height > top[at]!) top[at] = height;
}

/**
 * The box round all of the model that stands `over` this height and is at
 * least `thick` metres through both ways, so that a banner's pole, a fence or
 * a tree in the yard does not count; null if nothing does.
 */
export function massOver(
  {cell, side, top}: Heights,
  over: number,
  thick = 0.8,
): Mass | null {
  const run = Math.max(1, Math.round(thick / cell));
  // How many squares in a row are high enough, ending at each square, along
  // the rows and along the columns.
  const along = new Uint16Array(side * side);
  const down = new Uint16Array(side * side);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const at = row * side + column;
      if (top[at]! < over) continue;
      along[at] = (column > 0 ? along[at - 1]! : 0) + 1;
      down[at] = (row > 0 ? down[at - side]! : 0) + 1;
    }
  }
  let west = side;
  let east = -1;
  let north = side;
  let south = -1;
  let high = 0;
  // A square counts where a run of `run` both ways passes through it.
  const thickAlong = new Uint8Array(side * side);
  const thickDown = new Uint8Array(side * side);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const at = row * side + column;
      if (along[at]! >= run) {
        for (let k = 0; k < run; k++) thickAlong[at - k] = 1;
      }
      if (down[at]! >= run) {
        for (let k = 0; k < run; k++) thickDown[at - k * side] = 1;
      }
    }
  }
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const at = row * side + column;
      if (!thickAlong[at] || !thickDown[at]) continue;
      west = Math.min(west, column);
      east = Math.max(east, column);
      north = Math.min(north, row);
      south = Math.max(south, row);
      high = Math.max(high, top[at]!);
    }
  }
  if (east < 0) return null;
  const half = (side * cell) / 2;
  return {
    west: west * cell - half,
    east: (east + 1) * cell - half,
    north: north * cell - half,
    south: (south + 1) * cell - half,
    top: high,
  };
}
