/**
 * The ground a building in hand needs, washed softly into the ground while it
 * is held, so that the player need not hunt for it: wet flat land for a
 * paddy, the shore for a fishery (stronger where fish swim in reach), ground
 * in reach of rock for a quarry, hillside for a tea field, the coast for a
 * harbour and iron sand for a pit. A building any flat ground takes shows
 * nothing. A tile is washed if a footprint the ground takes covers it, by
 * footprint.ts's rules for the ground, its siting and its slope: so a lone
 * wet tile, too small for a paddy, is not.
 */
import * as THREE from 'three';
import {buildingDef} from '../sim/defs/buildings.ts';
import {MAX_SPREAD, ROCK_REACH} from '../sim/defs/terrain.ts';
import {givesWayToBuilding, groundTakes} from '../sim/footprint.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Site from '../sim/ids/siteRuleEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../sim/ids/types.ts';
import {playMax, playMin, type MapView} from '../sim/map.ts';
import {forEachReachTile} from '../sim/workArea.ts';

/** Bytes a tile: whether a footprint the ground takes covers it, and how
 * good a place it is (a fishery's shore with no fish in reach is a poor
 * one). */
export const SITE_BYTES = 2;
const YES = 255;
/** How good a place is a shore with no fish in reach. */
const POOR = 90;

/** More than there are kinds of ground or of what lies on it. */
const KINDS = 16;

const TERRAINS: readonly number[] = Object.values(Terrain);
const NODES: readonly number[] = Object.values(Node);

/** Scratch grids, a byte a tile, kept from one call to the next. */
let takesGrid: Uint8Array = new Uint8Array(0);
let reachGrid: Uint8Array = new Uint8Array(0);
let fishGrid: Uint8Array = new Uint8Array(0);
let wetSums: Int32Array = new Int32Array(0);

function scratch(grid: Uint8Array, tiles: number): Uint8Array {
  return grid.length === tiles ? grid : new Uint8Array(tiles);
}

/**
 * Write into `out` (SITE_BYTES a tile) where a building of `type` may stand
 * as far as its ground goes; false, and `out` left as it was, if any ground
 * it may stand on would do.
 */
export function siteGround(
  map: MapView,
  type: BuildingType,
  out: Uint8Array,
): boolean {
  const def = buildingDef(type);
  const {site} = def;
  if (
    site !== Site.wetFlat &&
    site !== Site.hillside &&
    site !== Site.onIronSand &&
    site !== Site.byWater &&
    site !== Site.coast &&
    site !== Site.onRock
  ) {
    return false;
  }
  const side = def.size;
  const spread = MAX_SPREAD[side]!;
  const {size, terrain, node, height, buildingAt} = map;
  const tiles = size * size;
  const lo = playMin(map);
  const hi = playMax(map);

  // What each ground and what lies on it allow, asked once rather than a
  // tile at a time: the answers depend on the kinds alone.
  const ground = new Uint8Array(KINDS);
  const givesWay = new Uint8Array(KINDS * KINDS);
  for (const t of TERRAINS) {
    ground[t] = groundTakes(side, t) ? 1 : 0;
    for (const n of NODES) {
      givesWay[n * KINDS + t] = givesWayToBuilding(n, t) ? 1 : 0;
    }
  }
  if (site === Site.wetFlat || site === Site.hillside) {
    const wanted = site === Site.wetFlat ? Terrain.wetFlat : Terrain.hillside;
    for (let t = 0; t < KINDS; t++) if (t !== wanted) ground[t] = 0;
  }

  // Which tiles take it: in play, free, and the ground its rule asks for
  // under every tile.
  const takes = (takesGrid = scratch(takesGrid, tiles));
  takes.fill(0);
  for (let y = lo; y < hi; y++) {
    for (let x = lo; x < hi; x++) {
      const i = y * size + x;
      if (buildingAt[i] !== -1) continue;
      const t = terrain[i]!;
      const n = node[i]!;
      // A pit stands on its sand, wherever it lies.
      const ok =
        site === Site.onIronSand
          ? n === Node.ironSand
          : ground[t] === 1 && givesWay[n * KINDS + t] === 1;
      if (ok) takes[i] = 1;
    }
  }

  // The rule round it: rock in the quarry's area (spread out from each rock,
  // as rocks are few: an area is symmetric), fish in a fishery's.
  const rock = site === Site.onRock;
  const reach = rock ? (reachGrid = scratch(reachGrid, tiles)) : null;
  if (reach) {
    stamp(
      map,
      ROCK_REACH,
      reach,
      n => n === Node.rock || n === Node.sulfurVent,
    );
  }
  const fish =
    type === BuildingTypeId.fishery
      ? (fishGrid = scratch(fishGrid, tiles))
      : null;
  if (fish) stamp(map, def.radius, fish, n => n === Node.fish);
  const shore =
    site === Site.byWater || site === Site.coast
      ? (wetSums = waterSums(map, site === Site.coast, wetSums))
      : null;

  out.fill(0);
  for (let y = 0; y + side <= size; y++) {
    for (let x = 0; x + side <= size; x++) {
      const at = y * size + x;
      if (reach && reach[at] === 0) continue;
      let ok = true;
      let low = Infinity;
      let high = -Infinity;
      for (let ty = y; ok && ty < y + side; ty++) {
        for (let tx = x; ok && tx < x + side; tx++) {
          const i = ty * size + tx;
          ok = takes[i] === 1;
          const h = height[i]!;
          if (h < low) low = h;
          if (h > high) high = h;
        }
      }
      if (!ok || high - low > spread) continue;
      // Water, or the coast, under it or on a tile along a side or a corner.
      if (shore && !boxHas(shore, size, x - 1, y - 1, x + side, y + side)) {
        continue;
      }
      const good = fish && fish[at] === 0 ? POOR : YES;
      for (let ty = y; ty < y + side; ty++) {
        for (let tx = x; tx < x + side; tx++) {
          const i = (ty * size + tx) * SITE_BYTES;
          out[i] = YES;
          if (good > out[i + 1]!) out[i + 1] = good;
        }
      }
    }
  }
  return true;
}

/**
 * How many tiles of water (or, for `coast`, of the sea) lie above and left of
 * each corner: (size + 1)² sums, so that any square's count is four reads.
 */
function waterSums(map: MapView, coast: boolean, sums: Int32Array): Int32Array {
  const {size, terrain, sea} = map;
  const across = size + 1;
  const out =
    sums.length === across * across ? sums : new Int32Array(across * across);
  for (let y = 0; y < size; y++) {
    let row = 0;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (terrain[i] === Terrain.water && (!coast || sea[i] === 1)) row++;
      out[(y + 1) * across + x + 1] = out[y * across + x + 1]! + row;
    }
  }
  return out;
}

/** Whether any is counted in the square from (x0, y0) to (x1, y1), corners
 * included, clipped to the map. */
function boxHas(
  sums: Int32Array,
  size: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  const across = size + 1;
  const left = Math.max(0, x0);
  const top = Math.max(0, y0);
  const right = Math.min(size, x1 + 1);
  const bottom = Math.min(size, y1 + 1);
  return (
    sums[bottom * across + right]! -
      sums[top * across + right]! -
      sums[bottom * across + left]! +
      sums[top * across + left]! >
    0
  );
}

/** Mark in `grid` every tile within the work area of `radius` (workArea.ts)
 * of a tile whose node matches. */
function stamp(
  map: MapView,
  radius: number,
  grid: Uint8Array,
  matches: (node: number) => boolean,
): void {
  const {size, node} = map;
  grid.fill(0);
  for (let i = 0; i < grid.length; i++) {
    if (!matches(node[i]!)) continue;
    const centre = {x: i % size, y: (i / size) | 0};
    forEachReachTile(size, centre, radius, (_x, _y, at) => {
      grid[at] = 1;
    });
  }
}

/** The picture the ground's shader reads the wash from (groundTexture.ts),
 * and the building whose ground it shows. */
export class SiteTint {
  /** The picture, a texel a tile, and how strongly it shows: 0 while no
   * building that needs special ground is in hand. */
  readonly uniforms: {
    uSite: THREE.IUniform<THREE.DataTexture>;
    uSiteShow: THREE.IUniform<number>;
  };
  #map: MapView;
  #bytes: Uint8Array<ArrayBuffer>;
  #type: BuildingType | null = null;
  /** The grids the picture was worked out from, as they were then. */
  #terrain: Uint8Array;
  #sea: Uint8Array;
  #node: Uint8Array;
  #buildingAt: Int32Array;
  #height: Float32Array;

  constructor(map: MapView) {
    this.#map = map;
    this.#bytes = new Uint8Array(map.size * map.size * SITE_BYTES);
    this.#terrain = map.terrain.slice();
    this.#sea = map.sea.slice();
    this.#node = map.node.slice();
    this.#buildingAt = map.buildingAt.slice();
    this.#height = map.height.slice();
    const texture = new THREE.DataTexture(
      this.#bytes,
      map.size,
      map.size,
      THREE.RGFormat,
      THREE.UnsignedByteType,
    );
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    // Rows of two bytes a texel need not end on four.
    texture.unpackAlignment = 1;
    this.uniforms = {uSite: {value: texture}, uSiteShow: {value: 0}};
  }

  /** The building in hand, or null for none. */
  hold(type: BuildingType | null): void {
    if (type === this.#type) return;
    this.#type = type;
    this.#work();
  }

  /** These tiles changed (all of them when null): work the picture out
   * again if one is shown and they changed what it is made from: ground,
   * sea, what lies there, buildings and heights. Trails do not. */
  refresh(tiles: readonly number[] | null): void {
    if (this.#type === null) return;
    if (tiles === null || this.#moved(tiles)) this.#work();
  }

  dispose(): void {
    this.uniforms.uSite.value.dispose();
  }

  #moved(tiles: readonly number[]): boolean {
    const map = this.#map;
    for (const i of tiles) {
      if (
        map.terrain[i] !== this.#terrain[i] ||
        map.sea[i] !== this.#sea[i] ||
        map.node[i] !== this.#node[i] ||
        map.buildingAt[i] !== this.#buildingAt[i] ||
        map.height[i] !== this.#height[i]
      ) {
        return true;
      }
    }
    return false;
  }

  #work(): void {
    const map = this.#map;
    const shown =
      this.#type !== null && siteGround(map, this.#type, this.#bytes);
    this.uniforms.uSiteShow.value = shown ? 1 : 0;
    if (!shown) return;
    this.uniforms.uSite.value.needsUpdate = true;
    this.#terrain.set(map.terrain);
    this.#sea.set(map.sea);
    this.#node.set(map.node);
    this.#buildingAt.set(map.buildingAt);
    this.#height.set(map.height);
  }
}
