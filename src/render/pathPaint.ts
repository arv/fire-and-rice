/**
 * Where the paths lie, as a picture for the ground to read
 * (groundTexture.ts): red is how much of a point a trail covers, green how
 * busy the ground there is (how many trails run close by, which in snow
 * decides how far it is trodden through to the earth), blue how packed the
 * earth is by a building and alpha the shade at its foot, several texels to
 * the tile. Being part of the ground's
 * own paint, a path follows every slope, dims with the fog and takes the
 * snow, with no skin over the ground to float or flicker.
 */
import * as THREE from 'three';
import {ribbonCover, type PathMap, type TileLines} from './pathRibbon.ts';

/** A square of tiles a building stands on. */
export interface Yard {
  x: number;
  y: number;
  side: number;
  /** Its building's turn about its middle, where it stands off the
   * quarters. */
  turn?: number;
  /** How busy it is, 0..1: a headquarters is trodden through to the earth
   * in snow. */
  busy?: number;
}

/** How far past a footprint, in tiles, the packed earth fades out. */
const YARD_FEATHER = 0.9;
/** And how far its contact shade reaches in and out. */
const SHADE_OUT = 0.6;
const SHADE_IN = 1.0;

/** How much further than its half side a square turned 45 degrees reaches,
 * for each tile of its side. */
const CORNER_REACH = (Math.SQRT2 - 1) / 2;

/** Texels along a tile's side. */
export const PATH_TEXELS = 8;
/** How far from a changed tile, in tiles, the picture can change: the line
 * through a tile looks two tiles round for a stair and one for how worn its
 * neighbours are, and a band spills less than a tile beyond it. */
const REACH = 3;
/** How far, in tiles, the trails round a point count toward how busy it is;
 * no further than REACH, which repaints what it can change. */
const BUSY_REACH = 2.5;
/** The weighted count of trail tiles round a point on a lone trail, and that
 * which counts as busy through and through: a little more than ground wholly
 * trodden (about 6.8), so that even a crossing keeps some snow. */
const BUSY_LONE = 2.8;
const BUSY_MOST = 7.5;
/** How much a tile of each PathLevel counts toward that: a faint track
 * hardly, a beaten trail for more than a trail, so that it is worn wider and
 * barer for its own traffic too. */
const BUSY_WEIGHT = [0, 0.1, 1, 1.5] as const;
/** Seconds of game time for a new trail to wear in to the full, and for one
 * given up to grow over: the sim makes a tile a trail all at once, and the
 * paint eases it. Part way, a trail is thinner and more broken, since the
 * ground's shader bites deeper into a fainter cover. */
const WEAR_IN_S = 14;
const GROW_OVER_S = 24;
/** Seconds between the steps of that easing: each sends rows to the chip. */
const EASE_STEP_S = 0.2;

export class PathPaint {
  readonly texture: THREE.DataTexture;
  readonly pixels: Uint8Array;
  #map: PathMap;
  /** How busy each texel is by the trails round it, and by the yard it is
   * in: green is the greater. */
  #trailBusy: Uint8Array;
  #yardBusy: Uint8Array;
  /** The tiles that may hold paint: those with a trail on or next to them
   * when last painted. */
  #painted: Uint8Array;
  /** What each texel's cover (red) is easing toward, and the tiles whose
   * texels are not there yet. */
  #goal: Uint8Array;
  #easing = new Set<number>();
  #waited = 0;
  /** Until the whole picture has gone to the graphics chip once, a part of
   * it must not be sent alone. */
  #uploaded = false;

  constructor(map: PathMap) {
    this.#map = map;
    this.#painted = new Uint8Array(map.size * map.size);
    const side = map.size * PATH_TEXELS;
    this.pixels = new Uint8Array(side * side * 4);
    this.#goal = new Uint8Array(side * side);
    this.#trailBusy = new Uint8Array(side * side);
    this.#yardBusy = new Uint8Array(side * side);
    const lines: TileLines = new Map();
    for (let y = 0; y < map.size; y++) {
      for (let x = 0; x < map.size; x++) this.#bake(x, y, lines);
    }
    // The trails there from the start are worn in already.
    for (let i = 0; i < side * side; i++) this.pixels[i * 4] = this.#goal[i]!;
    this.#easing.clear();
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
    for (const y of yards)
      next.set(`${y.x},${y.y},${y.side},${y.turn ?? 0},${y.busy ?? 0}`, y);
    const changed: Yard[] = [];
    for (const [key, y] of this.#yards) if (!next.has(key)) changed.push(y);
    for (const [key, y] of next) if (!this.#yards.has(key)) changed.push(y);
    this.#yards = next;
    if (changed.length === 0) return;
    const {size} = this.#map;
    const side = size * PATH_TEXELS;
    for (const c of changed) {
      // A turned yard's corners reach further along the grid.
      const margin = YARD_FEATHER + SHADE_IN + 0.5 + c.side * CORNER_REACH;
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
        const margin = YARD_FEATHER + SHADE_IN + 0.5 + y.side * CORNER_REACH;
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
          let busy = 0;
          for (const y of near) {
            let qx = px;
            let qy = py;
            if (y.turn) {
              // As the yard sees the point: turned back about its middle.
              const cx = y.x + y.side / 2;
              const cy = y.y + y.side / 2;
              const cos = Math.cos(y.turn);
              const sin = Math.sin(y.turn);
              qx = cx + (px - cx) * cos - (py - cy) * sin;
              qy = cy + (px - cx) * sin + (py - cy) * cos;
            }
            const dx = Math.max(y.x - qx, 0, qx - (y.x + y.side));
            const dy = Math.max(y.y - qy, 0, qy - (y.y + y.side));
            const outside = Math.hypot(dx, dy);
            // Inside, how far from the edge.
            const inside = Math.min(
              qx - y.x,
              y.x + y.side - qx,
              qy - y.y,
              y.y + y.side - qy,
            );
            const d = outside > 0 ? outside : -Math.max(inside, 0);
            const yard = 1 - smooth(0.05, YARD_FEATHER, d);
            packed = Math.max(packed, yard);
            busy = Math.max(busy, yard * (y.busy ?? 0));
            shade = Math.max(
              shade,
              (1 - smooth(-0.1, SHADE_OUT, d)) * smooth(-SHADE_IN, -0.1, d),
            );
          }
          const texel = v * side + u;
          const at = texel * 4;
          this.#yardBusy[texel] = Math.round(busy * 255);
          this.pixels[at + 1] = Math.max(
            this.#trailBusy[texel]!,
            this.#yardBusy[texel]!,
          );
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

  /**
   * Ease the trails that changed toward what they are now, `dt` seconds of
   * game time on: a new one wears in, one given up grows over.
   */
  step(dt: number): void {
    if (this.#easing.size === 0) return;
    this.#waited += dt;
    if (this.#waited < EASE_STEP_S) return;
    const up = Math.max(1, Math.round((255 * this.#waited) / WEAR_IN_S));
    const down = Math.max(1, Math.round((255 * this.#waited) / GROW_OVER_S));
    this.#waited = 0;
    const {size} = this.#map;
    const side = size * PATH_TEXELS;
    for (const tile of this.#easing) {
      const tx = tile % size;
      const ty = (tile / size) | 0;
      let there = true;
      for (let row = 0; row < PATH_TEXELS; row++) {
        const first = (ty * PATH_TEXELS + row) * side + tx * PATH_TEXELS;
        let moved = false;
        for (let texel = first; texel < first + PATH_TEXELS; texel++) {
          const now = this.pixels[texel * 4]!;
          const goal = this.#goal[texel]!;
          if (now === goal) continue;
          const next =
            now < goal ? Math.min(goal, now + up) : Math.max(goal, now - down);
          this.pixels[texel * 4] = next;
          moved = true;
          if (next !== goal) there = false;
        }
        if (moved && this.#uploaded) {
          this.texture.addUpdateRange(first * 4, PATH_TEXELS * 4);
        }
      }
      if (there) this.#easing.delete(tile);
    }
    this.texture.needsUpdate = true;
  }

  /** Paint again round the tiles whose trail changed. */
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
    // A band spills less than a tile, so with no trail on this tile or
    // round it there is nothing here.
    const near = this.#trailNear(tx, ty);
    const tile = ty * this.#map.size + tx;
    if (!near && !this.#painted[tile]) return false;
    this.#painted[tile] = near ? 1 : 0;
    this.#easing.add(tile);
    for (let row = 0; row < PATH_TEXELS; row++) {
      const v = ty * PATH_TEXELS + row;
      for (let col = 0; col < PATH_TEXELS; col++) {
        const u = tx * PATH_TEXELS + col;
        const px = (u + 0.5) / PATH_TEXELS;
        const py = (v + 0.5) / PATH_TEXELS;
        const cover = near ? ribbonCover(this.#map, px, py, lines) : 0;
        const texel = v * side + u;
        this.#goal[texel] = Math.round(cover * 255);
        this.#trailBusy[texel] =
          cover > 0 ? Math.round(this.#busy(px, py) * 255) : 0;
        this.pixels[texel * 4 + 1] = Math.max(
          this.#trailBusy[texel]!,
          this.#yardBusy[texel]!,
        );
      }
    }
    return true;
  }

  /** How busy the ground at a point is, 0 on a lone trail to 1 where many
   * meet, smoothly from point to point. */
  #busy(px: number, py: number): number {
    const {size, pathLevel} = this.#map;
    let sum = 0;
    const r = Math.ceil(BUSY_REACH);
    const tx = Math.floor(px);
    const ty = Math.floor(py);
    for (let y = ty - r; y <= ty + r; y++) {
      for (let x = tx - r; x <= tx + r; x++) {
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const weight = BUSY_WEIGHT[pathLevel[y * size + x]!] ?? 0;
        if (weight === 0) continue;
        const d = Math.hypot(x + 0.5 - px, y + 0.5 - py);
        sum += weight * Math.max(0, 1 - d / BUSY_REACH);
      }
    }
    return smooth(BUSY_LONE, BUSY_MOST, sum);
  }

  #trailNear(tx: number, ty: number): boolean {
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
