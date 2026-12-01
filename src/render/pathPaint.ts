/**
 * Where the paths lie, as a picture for the ground to read
 * (groundTexture.ts): red is how much of a point a trail covers, green how
 * much a road does, several texels to the tile. Being part of the ground's
 * own paint, a path follows every slope, dims with the fog and takes the
 * snow, with no skin over the ground to float or flicker.
 */
import * as THREE from 'three';
import {
  newPerPath,
  ribbonCover,
  type PathMap,
  type TileLines,
} from './pathRibbon.ts';

/** A square of tiles a building stands on. */
export interface Yard {
  x: number;
  y: number;
  side: number;
}

/** How far past a footprint, in tiles, the packed earth fades out. */
const YARD_FEATHER = 0.9;
/** And how far its contact shade reaches in and out. */
const SHADE_OUT = 0.6;
const SHADE_IN = 1.0;

/** Texels along a tile's side. */
export const PATH_TEXELS = 8;
/** How far from a changed tile, in tiles, the picture can change: the line
 * through a tile looks two tiles round for a stair, and a band spills less
 * than a tile beyond it. */
const REACH = 3;

export class PathPaint {
  readonly texture: THREE.DataTexture;
  readonly pixels: Uint8Array;
  #map: PathMap;
  /** The tiles that may hold paint: those with paving on or next to them
   * when last painted. */
  #painted: Uint8Array;
  /** Until the whole picture has gone to the graphics chip once, a part of
   * it must not be sent alone. */
  #uploaded = false;

  constructor(map: PathMap) {
    this.#map = map;
    this.#painted = new Uint8Array(map.size * map.size);
    const side = map.size * PATH_TEXELS;
    this.pixels = new Uint8Array(side * side * 4);
    const lines: TileLines = new Map();
    for (let y = 0; y < map.size; y++) {
      for (let x = 0; x < map.size; x++) this.#bake(x, y, lines);
    }
    this.texture = new THREE.DataTexture(this.pixels, side, side);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.onUpdate = () => {
      this.#uploaded = true;
    };
    this.texture.needsUpdate = true;
  }

  /**
   * The graphics chip has lost its copy (a lost and restored context): the
   * next upload must be the whole picture, not the strip last changed,
   * which on a fresh texture would leave the rest blank.
   */
  reupload(): void {
    this.#uploaded = false;
    this.texture.clearUpdateRanges();
    this.texture.needsUpdate = true;
  }

  #yards = new Map<string, Yard>();

  /**
   * The yards of the buildings now standing: blue is packed, worn earth
   * round and under each, green-free and ragged at the edge once the ground
   * shader has had its way, alpha the darker contact shade at the foot of
   * the walls. Only what changed is painted again.
   */
  setYards(yards: readonly Yard[]): void {
    const next = new Map<string, Yard>();
    for (const y of yards) next.set(`${y.x},${y.y},${y.side}`, y);
    const changed: Yard[] = [];
    for (const [key, y] of this.#yards) if (!next.has(key)) changed.push(y);
    for (const [key, y] of next) if (!this.#yards.has(key)) changed.push(y);
    this.#yards = next;
    if (changed.length === 0) return;
    const {size} = this.#map;
    const side = size * PATH_TEXELS;
    const margin = YARD_FEATHER + SHADE_IN + 0.5;
    for (const c of changed) {
      const x0 = Math.max(0, Math.floor((c.x - margin) * PATH_TEXELS));
      const y0 = Math.max(0, Math.floor((c.y - margin) * PATH_TEXELS));
      const x1 = Math.min(
        side,
        Math.ceil((c.x + c.side + margin) * PATH_TEXELS),
      );
      const y1 = Math.min(
        side,
        Math.ceil((c.y + c.side + margin) * PATH_TEXELS),
      );
      const near: Yard[] = [];
      for (const y of next.values()) {
        if (
          y.x - margin < x1 / PATH_TEXELS &&
          y.x + y.side + margin > x0 / PATH_TEXELS &&
          y.y - margin < y1 / PATH_TEXELS &&
          y.y + y.side + margin > y0 / PATH_TEXELS
        ) {
          near.push(y);
        }
      }
      for (let v = y0; v < y1; v++) {
        for (let u = x0; u < x1; u++) {
          const px = (u + 0.5) / PATH_TEXELS;
          const py = (v + 0.5) / PATH_TEXELS;
          let packed = 0;
          let shade = 0;
          for (const y of near) {
            const dx = Math.max(y.x - px, 0, px - (y.x + y.side));
            const dy = Math.max(y.y - py, 0, py - (y.y + y.side));
            const outside = Math.hypot(dx, dy);
            // Inside, how far from the edge.
            const inside = Math.min(
              px - y.x,
              y.x + y.side - px,
              py - y.y,
              y.y + y.side - py,
            );
            const d = outside > 0 ? outside : -Math.max(inside, 0);
            packed = Math.max(packed, 1 - smooth(0.05, YARD_FEATHER, d));
            shade = Math.max(
              shade,
              (1 - smooth(-0.1, SHADE_OUT, d)) * smooth(-SHADE_IN, -0.1, d),
            );
          }
          const at = (v * side + u) * 4;
          this.pixels[at + 2] = Math.round(packed * 255);
          this.pixels[at + 3] = Math.round(shade * 255);
        }
      }
      if (this.#uploaded) {
        for (let v = y0; v < y1; v++) {
          this.texture.addUpdateRange((v * side + x0) * 4, (x1 - x0) * 4);
        }
      }
    }
    this.texture.needsUpdate = true;
  }

  /** Paint again round the tiles whose paving changed. */
  repaint(tiles: readonly number[]): void {
    const {size} = this.#map;
    const stale = new Set<number>();
    for (const idx of tiles) {
      const cx = idx % size;
      const cy = (idx / size) | 0;
      for (let y = cy - REACH; y <= cy + REACH; y++) {
        for (let x = cx - REACH; x <= cx + REACH; x++) {
          if (x >= 0 && y >= 0 && x < size && y < size) {
            stale.add(y * size + x);
          }
        }
      }
    }
    if (stale.size === 0) return;
    const side = size * PATH_TEXELS;
    const lines: TileLines = new Map();
    for (const idx of stale) {
      const x = idx % size;
      const y = (idx / size) | 0;
      if (!this.#bake(x, y, lines) || !this.#uploaded) continue;
      for (let row = 0; row < PATH_TEXELS; row++) {
        const first = (y * PATH_TEXELS + row) * side + x * PATH_TEXELS;
        this.texture.addUpdateRange(first * 4, PATH_TEXELS * 4);
      }
    }
    this.texture.needsUpdate = true;
  }

  /** Paint one tile's texels; false if they stayed blank as they were. */
  #bake(tx: number, ty: number, lines: TileLines): boolean {
    const side = this.#map.size * PATH_TEXELS;
    // A band spills less than a tile, so with no paving on this tile or
    // round it there is nothing here.
    const near = this.#pavingNear(tx, ty);
    const tile = ty * this.#map.size + tx;
    if (!near && !this.#painted[tile]) return false;
    this.#painted[tile] = near ? 1 : 0;
    const cover = newPerPath();
    for (let row = 0; row < PATH_TEXELS; row++) {
      const v = ty * PATH_TEXELS + row;
      for (let col = 0; col < PATH_TEXELS; col++) {
        const u = tx * PATH_TEXELS + col;
        if (near) {
          ribbonCover(
            this.#map,
            (u + 0.5) / PATH_TEXELS,
            (v + 0.5) / PATH_TEXELS,
            cover,
            lines,
          );
        }
        const at = (v * side + u) * 4;
        this.pixels[at] = Math.round(cover.trail * 255);
        this.pixels[at + 1] = Math.round(cover.road * 255);
      }
    }
    return true;
  }

  #pavingNear(tx: number, ty: number): boolean {
    const {size, pathLevel} = this.#map;
    for (let y = ty - 1; y <= ty + 1; y++) {
      for (let x = tx - 1; x <= tx + 1; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        if (pathLevel[y * size + x] !== 0) return true;
      }
    }
    return false;
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
