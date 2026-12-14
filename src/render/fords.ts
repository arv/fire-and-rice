/**
 * Where the rivers are forded. The sim has no fords as such: the map
 * generator lays a causeway of flat land straight across a river there, one
 * tile wide (sim/mapGen.ts). The view finds those from the map alone and
 * draws the river unbroken over them, with a bridge along the causeway
 * (bridge.ts), so that whoever crosses walks down the bridge's middle. The
 * sim hears none of it.
 *
 * A ford is a straight run of open tiles along a row or a column, with a
 * river's water beside each of them, on both sides of one at least, and
 * open land at both its ends. Lengths are in tiles.
 */
import {inBounds, tileIdx} from '../shared/grid.ts';
import {FORD_LONGEST, FORD_SHORTEST} from '../sim/defs/mapGen.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';

/** What the search reads of the map. */
export type FordMap = Pick<MapView, 'size' | 'terrain' | 'sea'>;

export interface Vec {
  x: number;
  y: number;
}

export interface Ford {
  /** The middle of the causeway, on the line through its tiles' middles. */
  x: number;
  y: number;
  /** The way the causeway runs, across the river, a unit vector along the
   * grid: the way a bridge runs. */
  across: Vec;
  /** Square to `across`: up and down the river. */
  along: Vec;
  /** How many tiles the causeway has: the length of a bridge's span, less
   * its ends on the banks. */
  length: number;
  /** The causeway's tiles, which the river would run over, in map order. */
  tiles: readonly number[];
}

/** Ground a river can be crossed on, and stepped onto at the ends: not a
 * hill, a wood or a mountain. */
function open(map: FordMap, x: number, y: number): boolean {
  if (!inBounds(x, y, map.size)) return false;
  const terrain = map.terrain[tileIdx(x, y, map.size)];
  return terrain === Terrain.flat || terrain === Terrain.wetFlat;
}

/** Fresh water: a river or a pond, not the sea. */
function fresh(map: FordMap, x: number, y: number): boolean {
  if (!inBounds(x, y, map.size)) return false;
  const i = tileIdx(x, y, map.size);
  return map.terrain[i] === Terrain.water && map.sea[i] === 0;
}

/** The fords of a map, in map order of their first tile. */
export function findFords(map: FordMap): Ford[] {
  const {size} = map;
  const fords: Ford[] = [];
  for (const across of [
    {x: 1, y: 0},
    {x: 0, y: 1},
  ]) {
    const side = {x: across.y, y: across.x};
    /** How many of a tile's two sides are a river's: -1 for no causeway. */
    const flanks = (x: number, y: number): number => {
      if (!open(map, x, y)) return -1;
      const n =
        (fresh(map, x - side.x, y - side.y) ? 1 : 0) +
        (fresh(map, x + side.x, y + side.y) ? 1 : 0);
      return n === 0 ? -1 : n;
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // From the first tile of a run only.
        if (flanks(x, y) < 0 || flanks(x - across.x, y - across.y) >= 0) {
          continue;
        }
        let length = 0;
        let bridged = false;
        for (;;) {
          const n = flanks(x + across.x * length, y + across.y * length);
          if (n < 0) break;
          bridged ||= n === 2;
          length++;
        }
        if (!bridged || length < FORD_SHORTEST || length > FORD_LONGEST) {
          continue;
        }
        // Land to step off onto at either end.
        if (
          !open(map, x - across.x, y - across.y) ||
          !open(map, x + across.x * length, y + across.y * length)
        ) {
          continue;
        }
        const tiles = Array.from({length}, (_, k) =>
          tileIdx(x + across.x * k, y + across.y * k, size),
        );
        fords.push({
          x: x + 0.5 + (across.x * (length - 1)) / 2,
          y: y + 0.5 + (across.y * (length - 1)) / 2,
          across,
          along: side,
          length,
          tiles,
        });
      }
    }
  }
  return fords.sort((a, b) => a.tiles[0]! - b.tiles[0]!);
}
