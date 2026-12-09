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
import {inBounds, tileIdx} from '../shared/grid.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {MAX_SPREAD, ROCK_REACH} from '../sim/defs/terrain.ts';
import {givesWayToBuilding, groundTakes} from '../sim/footprint.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Site from '../sim/ids/siteRuleEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../sim/ids/types.ts';
import {inPlayArea, isCoast, type MapView} from '../sim/map.ts';
import {forEachReachTile} from '../sim/workArea.ts';

/** Bytes a tile: whether a footprint the ground takes covers it, and how
 * good a place it is (a fishery's shore with no fish in reach is a poor
 * one). */
export const SITE_BYTES = 2;
const YES = 255;
/** How good a place is a shore with no fish in reach. */
const POOR = 90;

type Matches = (i: number) => boolean;

/** What a footprint's ground must be: each of its tiles, and the tile it is
 * placed by (its top-left). */
interface Rule {
  each?: Matches;
  anchor?: Matches;
}

function ruleOf(map: MapView, type: BuildingType): Rule | null {
  const {site, size: side} = buildingDef(type);
  const {terrain, node} = map;
  switch (site) {
    case Site.wetFlat:
      return {each: i => terrain[i] === Terrain.wetFlat};
    case Site.hillside:
      return {each: i => terrain[i] === Terrain.hillside};
    case Site.onIronSand:
      return {each: i => node[i] === Node.ironSand};
    // Water, or the coast, on a tile along any side of it or on a corner.
    case Site.byWater:
      return {
        anchor: ring(map, side, i => terrain[i] === Terrain.water),
      };
    case Site.coast:
      return {anchor: ring(map, side, i => isCoast(map, i))};
    // In the area the quarry works, round its tile.
    case Site.onRock:
      return {
        anchor: inArea(
          map,
          ROCK_REACH,
          i => node[i] === Node.rock || node[i] === Node.sulfurVent,
        ),
      };
    default:
      return null;
  }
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
  const rule = ruleOf(map, type);
  if (!rule) return false;
  const def = buildingDef(type);
  const side = def.size;
  const spread = MAX_SPREAD[side]!;
  const {size, terrain, node, height} = map;
  const sand = def.site === Site.onIronSand;
  const takes = (x: number, y: number): boolean => {
    if (!inPlayArea(map, x, y)) return false;
    const i = tileIdx(x, y, size);
    if (map.buildingAt[i] !== -1) return false;
    // A pit stands on its sand, wherever it lies.
    if (sand && node[i] === Node.ironSand) return true;
    return (
      groundTakes(side, terrain[i]!) &&
      givesWayToBuilding(node[i]!, terrain[i]!) &&
      (rule.each?.(i) ?? true)
    );
  };
  const fish =
    type === BuildingTypeId.fishery
      ? inArea(map, def.radius, i => node[i] === Node.fish)
      : null;
  out.fill(0);
  for (let y = 0; y + side <= size; y++) {
    for (let x = 0; x + side <= size; x++) {
      const at = tileIdx(x, y, size);
      if (rule.anchor && !rule.anchor(at)) continue;
      let ok = true;
      let low = Infinity;
      let high = -Infinity;
      for (let ty = y; ok && ty < y + side; ty++) {
        for (let tx = x; ok && tx < x + side; tx++) {
          ok = takes(tx, ty);
          const h = height[tileIdx(tx, ty, size)]!;
          low = Math.min(low, h);
          high = Math.max(high, h);
        }
      }
      if (!ok || high - low > spread) continue;
      const good = fish && !fish(at) ? POOR : YES;
      for (let ty = y; ty < y + side; ty++) {
        for (let tx = x; tx < x + side; tx++) {
          const i = tileIdx(tx, ty, size) * SITE_BYTES;
          out[i] = YES;
          out[i + 1] = Math.max(out[i + 1]!, good);
        }
      }
    }
  }
  return true;
}

/** Whether a match lies in the ring of tiles round a footprint of `side`
 * placed by a tile, or under it. Worked out once for the whole map, by
 * spreading out from each match to the footprints that have it so. */
function ring(map: MapView, side: number, matches: Matches): Matches {
  const {size} = map;
  const reached = new Uint8Array(size * size);
  for (let i = 0; i < reached.length; i++) {
    if (!matches(i)) continue;
    const x = i % size;
    const y = (i / size) | 0;
    for (let ay = y - side; ay <= y + 1; ay++) {
      for (let ax = x - side; ax <= x + 1; ax++) {
        if (inBounds(ax, ay, size)) reached[tileIdx(ax, ay, size)] = 1;
      }
    }
  }
  return i => reached[i] === 1;
}

/** Whether a match lies in the work area of `radius` round a tile
 * (workArea.ts). Worked out the same way: an area is symmetric. */
function inArea(map: MapView, radius: number, matches: Matches): Matches {
  const {size} = map;
  const reached = new Uint8Array(size * size);
  for (let i = 0; i < reached.length; i++) {
    if (!matches(i)) continue;
    const centre = {x: i % size, y: (i / size) | 0};
    forEachReachTile(size, centre, radius, (_x, _y, at) => {
      reached[at] = 1;
    });
  }
  return i => reached[i] === 1;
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

  constructor(map: MapView) {
    this.#map = map;
    this.#bytes = new Uint8Array(map.size * map.size * SITE_BYTES);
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
    this.refresh();
  }

  /** The map changed: work the picture out again, if one is shown. */
  refresh(): void {
    const shown =
      this.#type !== null && siteGround(this.#map, this.#type, this.#bytes);
    this.uniforms.uSiteShow.value = shown ? 1 : 0;
    if (shown) this.uniforms.uSite.value.needsUpdate = true;
  }

  dispose(): void {
    this.uniforms.uSite.value.dispose();
  }
}
