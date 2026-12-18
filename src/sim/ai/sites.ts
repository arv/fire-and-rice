/**
 * Where to put a building. It looks only at a window around home, throws
 * out ground that cannot do with a few cheap tests, ranks what is left by
 * what the building is for, and asks the sim's own placement rules about the
 * best ones alone.
 *
 * It builds only on ground the seat has had in sight, on its own side of the
 * map and away from what it has seen of its rivals, and leaves a tile of room
 * round every building so that carriers can always get by. A door goes only
 * where carriers from a store could walk up to it with the building standing.
 *
 * The ground itself (trees, rock left, what stands where) it reads as it is,
 * not as the seat last saw it: the sim would turn down a build on a spot
 * taken out of sight just the same.
 */
import {inBounds, tileIdx} from '../../shared/grid.ts';
import {clamp, exactDist} from '../../shared/math.ts';
import {footprintGap, footprintInReach} from '../auras.ts';
import {
  AI_BUILD_REACH,
  AI_PIT_SAFETY,
  AI_RALLY_DISTANCE,
  AI_RESOURCE_REACH,
  AI_RIVAL_ROOM,
  AI_THREAT_RADIUS,
  AI_TOWER_DISTANCE,
} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {ROCK_REACH} from '../defs/terrain.ts';
import {
  doorTile,
  footprintContains,
  footprintOf,
  forEachFootprintTile,
  givesWayToBuilding,
  groundTakes,
  placementProblem,
  type Facing,
  type Footprint,
  type Tile,
} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as SiteRule from '../ids/siteRuleEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId, NodeId} from '../ids/types.ts';
import {inPlayArea, isCoast, type GameMap} from '../map.ts';
import {nearestWalkable} from '../path.ts';
import {connected, reachWithout} from '../routing.ts';
import {doorIdx, storesOf} from '../systems/logisticsPlaces.ts';
import {areaSpan, forEachReachTile, inArea} from '../workArea.ts';
import type {Building} from '../world.ts';
import {allOf, centreOf} from './census.ts';
import {frontPoint, homeOf, type AiContext} from './context.ts';

export interface Site {
  x: number;
  y: number;
  facing: Facing;
}

/** How many of the best-ranked spots the placement rules are asked about. */
const SPOTS_TRIED = 48;

/**
 * Sums over a square of the map: how many of something lie in any rectangle
 * of it, in constant time.
 */
class Sums {
  readonly #x0: number;
  readonly #y0: number;
  readonly #side: number;
  readonly #sums: Float32Array;

  constructor(
    map: GameMap,
    centre: Tile,
    reach: number,
    value: (idx: number) => number,
  ) {
    this.#x0 = centre.x - reach;
    this.#y0 = centre.y - reach;
    this.#side = reach * 2 + 1;
    const w = this.#side + 1;
    this.#sums = new Float32Array(w * w);
    for (let y = 0; y < this.#side; y++) {
      let row = 0;
      for (let x = 0; x < this.#side; x++) {
        const tx = this.#x0 + x;
        const ty = this.#y0 + y;
        if (inBounds(tx, ty, map.size)) {
          row += value(tileIdx(tx, ty, map.size));
        }
        this.#sums[(y + 1) * w + x + 1] = this.#sums[y * w + x + 1]! + row;
      }
    }
  }

  /** The sum in the circle of `radius` round a one-tile footprint: a work
   * area (workArea.ts), taken row by row. */
  circle(f: Footprint, radius: number): number {
    let n = 0;
    const far = Math.floor(areaSpan(radius));
    for (let dy = -far; dy <= far; dy++) {
      let half = far;
      while (!inArea(half, dy, radius)) half--;
      const row = {x: f.x - half, y: f.y + dy, side: 1};
      n += this.#box(row.x, row.y, f.x + half + 1, row.y + 1);
    }
    return n;
  }

  /** The sum within `radius` tiles of a footprint, as a square. */
  around(f: Footprint, radius: number): number {
    return this.#box(
      f.x - radius,
      f.y - radius,
      f.x + f.side + radius,
      f.y + f.side + radius,
    );
  }

  #box(left: number, top: number, right: number, bottom: number): number {
    const side = this.#side;
    const w = side + 1;
    const x0 = clamp(left - this.#x0, 0, side);
    const y0 = clamp(top - this.#y0, 0, side);
    const x1 = clamp(right - this.#x0, 0, side);
    const y1 = clamp(bottom - this.#y0, 0, side);
    const s = this.#sums;
    return (
      s[y1 * w + x1]! - s[y0 * w + x1]! - s[y1 * w + x0]! + s[y0 * w + x0]!
    );
  }
}

/** The tiles the seat's gatherers of one type already work. */
function claimedBy(
  ctx: AiContext,
  type: BuildingTypeId,
  radius: number,
): (idx: number) => boolean {
  const {size} = ctx.world.map;
  const reaches = allOf(ctx.census, type).map(footprintOf);
  return idx => {
    const x = idx % size;
    const y = (idx / size) | 0;
    return reaches.some(f => inArea(x - f.x, y - f.y, radius));
  };
}

/** Ground a forester could plant on, near enough. */
function plantable(map: GameMap, idx: number): number {
  if (map.node[idx] !== Node.none || map.buildingAt[idx] !== -1) return 0;
  const terrain = map.terrain[idx]!;
  return terrain === Terrain.forest ||
    terrain === Terrain.flat ||
    terrain === Terrain.hillside
    ? 1
    : 0;
}

/** Mature trees count whole and saplings half. */
function wood(map: GameMap, idx: number): number {
  if (map.node[idx] === Node.tree) return 1;
  return map.node[idx] === Node.sapling ? 0.5 : 0;
}

/** Trees and saplings within a gatherer's reach. */
export function woodWithin(map: GameMap, f: Footprint, radius: number): number {
  return countWithin(map, f, radius, idx => wood(map, idx));
}

/** The sum over the work area round a one-tile building. */
export function countWithin(
  map: GameMap,
  f: Footprint,
  radius: number,
  value: (idx: number) => number,
): number {
  let n = 0;
  forEachReachTile(map.size, f, radius, (_x, _y, idx) => (n += value(idx)));
  return n;
}

/** What a spot is worth to a building, or null if it is no use there. */
type Score = (f: Footprint) => number | null;

interface Search {
  around: Tile;
  reach: number;
  score: Score;
}

function distanceTo(f: Footprint, to: {x: number; y: number}): number {
  return exactDist(f.x + f.side / 2 - to.x, f.y + f.side / 2 - to.y);
}

/** How to look for ground for each kind of building. */
function searchFor(
  ctx: AiContext,
  type: BuildingTypeId,
  sulfur: boolean,
): Search {
  const {census} = ctx;
  const {map} = ctx.world;
  const home = homeOf(ctx);
  const at = {x: Math.floor(home.x), y: Math.floor(home.y)};
  const near = (f: Footprint): number => distanceTo(f, home);
  const close = (reach = AI_BUILD_REACH): Search => ({
    around: at,
    reach,
    score: f => -near(f),
  });
  const sums = (value: (idx: number) => number, radius: number): Sums =>
    new Sums(map, at, AI_RESOURCE_REACH + radius + 3, value);
  const gaps = (f: Footprint, others: readonly Building[], reach: number) =>
    others.filter(b => footprintGap(f, footprintOf(b)) <= reach).length;
  /** How many of `others` a building here would reach (sim/auras.ts). */
  const reached = (f: Footprint, others: readonly Building[], radius: number) =>
    others.filter(b => footprintInReach(f, footprintOf(b), radius)).length;

  switch (type) {
    case B.woodcutter: {
      const {radius} = buildingDef(type);
      const claimed = claimedBy(ctx, type, radius);
      const trees = sums(
        idx => wood(map, idx) * (claimed(idx) ? 0.25 : 1),
        radius,
      );
      const foresters = allOf(census, B.forester);
      return {
        around: at,
        reach: AI_RESOURCE_REACH,
        score: f => {
          const n = trees.circle(f, radius);
          const tended = gaps(f, foresters, radius) > 0;
          if (n < (tended ? 2 : 5)) return null;
          return Math.min(n, 30) + (tended ? 8 : 0) - near(f) * 0.4;
        },
      };
    }
    case B.forester: {
      const {radius} = buildingDef(type);
      const room = sums(idx => plantable(map, idx), radius);
      const cutters = allOf(census, B.woodcutter);
      const foresters = allOf(census, B.forester);
      const untended = cutters.filter(
        c => gaps(footprintOf(c), foresters, radius) === 0,
      );
      return {
        around: at,
        reach: AI_RESOURCE_REACH,
        score: f => {
          const open = room.circle(f, radius);
          if (open < 10) return null;
          const serves = gaps(f, cutters, radius);
          if (cutters.length > 0 && serves === 0) return null;
          return (
            gaps(f, untended, radius) * 20 +
            serves * 5 +
            Math.min(open, 80) / 4 -
            near(f) * 0.3
          );
        },
      };
    }
    case B.quarry: {
      if (sulfur) {
        // A quarry for sulfur stands by a vent, and keeps off the rock: it
        // works rock first, and rock it would never be short of.
        const vents = sums(
          idx => (map.node[idx] === Node.sulfurVent ? 1 : 0),
          ROCK_REACH,
        );
        const rock = sums(
          idx => (map.node[idx] === Node.rock ? 1 : 0),
          ROCK_REACH,
        );
        return {
          around: at,
          reach: AI_RESOURCE_REACH,
          score: f => {
            const n = vents.circle(f, ROCK_REACH);
            if (n < 1 || rock.circle(f, ROCK_REACH) > 0) return null;
            return Math.min(n, 4) * 6 - near(f) * 0.5;
          },
        };
      }
      // A cluster of rock can feed two quarries: one already working it
      // only makes it count for less.
      const claimed = claimedBy(ctx, type, ROCK_REACH);
      const rocks = sums(
        idx => (map.node[idx] === Node.rock ? (claimed(idx) ? 0.4 : 1) : 0),
        ROCK_REACH,
      );
      return {
        around: at,
        reach: AI_RESOURCE_REACH,
        score: f => {
          // The sums are of fractions: half a rock is no rock at all.
          const n = rocks.circle(f, ROCK_REACH);
          return n < 0.2 ? null : Math.min(n, 5) * 6 - near(f) * 0.5;
        },
      };
    }
    case B.fishery: {
      const {radius} = buildingDef(type);
      const claimed = claimedBy(ctx, type, radius);
      const fish = sums(
        idx => (map.node[idx] === Node.fish && !claimed(idx) ? 1 : 0),
        radius,
      );
      return {
        around: at,
        reach: AI_RESOURCE_REACH,
        score: f => {
          const n = fish.circle(f, radius);
          return n === 0 ? null : Math.min(n, 4) * 8 - near(f) * 0.5;
        },
      };
    }
    case B.harbour: {
      const shore = sums(idx => (isCoast(map, idx) ? 1 : 0), 1);
      return {
        around: at,
        reach: AI_RESOURCE_REACH,
        score: f => (shore.around(f, 1) === 0 ? null : -near(f)),
      };
    }
    case B.ironSandPit: {
      const middle = {x: map.size / 2, y: map.size / 2};
      return {
        around: at,
        reach: AI_RESOURCE_REACH,
        score: f => distanceTo(f, middle) * AI_PIT_SAFETY - near(f),
      };
    }
    case B.ricePaddy: {
      const paddies = allOf(census, type);
      return {
        around: at,
        reach: AI_BUILD_REACH,
        score: f => (gaps(f, paddies, 3) > 0 ? 3 : 0) - near(f),
      };
    }
    case B.charcoalKiln: {
      const cutters = allOf(census, B.woodcutter).map(centreOf);
      const n = cutters.length;
      const middle =
        n === 0
          ? home
          : {
              x: cutters.reduce((sum, c) => sum + c.x, 0) / n,
              y: cutters.reduce((sum, c) => sum + c.y, 0) / n,
            };
      return {
        around: at,
        reach: AI_BUILD_REACH,
        score: f => -near(f) - distanceTo(f, middle) * 0.5,
      };
    }
    case B.scribeHouse: {
      const {radius} = buildingDef(type);
      const paddies = allOf(census, B.ricePaddy);
      return {
        around: at,
        reach: AI_BUILD_REACH,
        score: f => {
          const n = reached(f, paddies, radius);
          return n === 0 ? null : n * 15 - near(f) * 0.3;
        },
      };
    }
    case B.shrine: {
      const {radius} = buildingDef(type);
      const busy = census.buildings.filter(
        b => buildingDef(b.type).workers > 0,
      );
      return {
        around: at,
        reach: AI_BUILD_REACH,
        score: f => reached(f, busy, radius) * 10 - near(f) * 0.3,
      };
    }
    case B.watchtower: {
      const towers = [
        ...allOf(census, B.watchtower),
        ...allOf(census, B.fort),
        ...allOf(census, B.castle),
      ].map(centreOf);
      const front = frontPoint(ctx, AI_TOWER_DISTANCE);
      return {
        around: front,
        reach: 14,
        // Apart from one another, so that each watches new ground.
        score: f =>
          -distanceTo(f, front) -
          (towers.some(t => distanceTo(f, t) < 10) ? 20 : 0),
      };
    }
    case B.fort: {
      const front = frontPoint(ctx, AI_RALLY_DISTANCE);
      return {
        around: front,
        reach: 16,
        score: f => -distanceTo(f, front) - near(f) * 0.3,
      };
    }
    case B.castleTown: {
      // It must touch a castle of the seat's: the ground round its first.
      const castle = allOf(census, B.castle).find(b => b.state === State.built);
      if (!castle) return close();
      const at = centreOf(castle);
      return {
        around: {x: Math.floor(at.x), y: Math.floor(at.y)},
        reach: buildingDef(B.castle).size + buildingDef(type).size + 1,
        score: f => -distanceTo(f, at),
      };
    }
    default:
      return close();
  }
}

/** Whether a footprint could take this building as far as the cheap tests
 * go: seen ground of the right kind, nothing on it, and room around it. */
function fits(ctx: AiContext, type: BuildingTypeId, f: Footprint): boolean {
  const {map} = ctx.world;
  const {site} = buildingDef(type);
  // Wet land is for paddies; whatever must stand by water or on sand may
  // use it too.
  const wetAllowed =
    site === SiteRule.wetFlat ||
    site === SiteRule.byWater ||
    site === SiteRule.onIronSand;
  for (let y = f.y - 1; y <= f.y + f.side; y++) {
    for (let x = f.x - 1; x <= f.x + f.side; x++) {
      if (!inPlayArea(map, x, y)) {
        if (footprintContains(f, x, y)) return false;
        continue;
      }
      const i = tileIdx(x, y, map.size);
      const inside = footprintContains(f, x, y);
      if (!inside) {
        if (map.buildingAt[i] !== -1) return false;
        continue;
      }
      if (!ctx.sight.explored(x, y) || map.buildingAt[i] !== -1) return false;
      const terrain = map.terrain[i]!;
      if (site === SiteRule.onIronSand) {
        if (map.node[i] !== Node.ironSand || map.nodeAmt[i] === 0) {
          return false;
        }
        continue;
      }
      if (
        !givesWayToBuilding(map.node[i]!, terrain) ||
        !groundTakes(f.side, terrain)
      ) {
        return false;
      }
      if (site === SiteRule.wetFlat && terrain !== Terrain.wetFlat) {
        return false;
      }
      if (site === SiteRule.hillside && terrain !== Terrain.hillside) {
        return false;
      }
      if (!wetAllowed && terrain === Terrain.wetFlat) return false;
    }
  }
  return true;
}

/** The tiles a footprint covers. */
function tilesOf(f: Footprint, size: number): number[] {
  const out: number[] = [];
  forEachFootprintTile(f, (x, y) => out.push(tileIdx(x, y, size)));
  return out;
}

/** Where the rivals still in the match started: no secret. */
function rivalStarts(ctx: AiContext): Tile[] {
  const {world} = ctx;
  return world.players
    .filter(p => p.id !== ctx.owner && p.alive)
    .flatMap(p => world.starts[p.id] ?? []);
}

/**
 * Whether a tile is on the seat's side of the map: no nearer to a rival's
 * start than to its own. A quarry under a rival's walls would soon be lost,
 * and defending it would be an attack.
 */
function ownSide(ctx: AiContext): (x: number, y: number) => boolean {
  const home = homeOf(ctx);
  const rivals = rivalStarts(ctx);
  return (x, y) => {
    const mine = (x - home.x) ** 2 + (y - home.y) ** 2;
    return rivals.every(r => (x - r.x) ** 2 + (y - r.y) ** 2 >= mine);
  };
}

/** The best spot for a building, with the way its door should face, or null
 * if there is none within reach. */
export function findSite(
  ctx: AiContext,
  type: BuildingTypeId,
  sulfur = false,
): Site | null {
  const {world, census, memory} = ctx;
  const {map} = world;
  const {size: side} = buildingDef(type);
  const {around, reach, score} = searchFor(ctx, type, sulfur);
  const ours = ownSide(ctx);
  // Nothing goes up under the eyes of enemy soldiers: a watchtower's site
  // would be knocked down as fast as it was placed. Nor hard by a rival's
  // buildings.
  const foes = ctx.sight.rivalSoldiers(world);
  const theirs = ctx.sight.rivalBuildings(world).map(centreOf);
  const safe = (x: number, y: number): boolean =>
    foes.every(u => exactDist(u.x - x, u.y - y) > AI_THREAT_RADIUS) &&
    theirs.every(b => exactDist(b.x - x, b.y - y) > AI_RIVAL_ROOM);
  const found: {x: number; y: number; worth: number}[] = [];
  for (let y = around.y - reach; y <= around.y + reach; y++) {
    for (let x = around.x - reach; x <= around.x + reach; x++) {
      if (!inPlayArea(map, x, y)) continue;
      const f = {x, y, side};
      // The cheapest test first: most tiles fail on their own.
      const i = tileIdx(x, y, map.size);
      if (map.buildingAt[i] !== -1 || !ctx.sight.explored(x, y)) continue;
      if (!ours(x, y) || !fits(ctx, type, f)) continue;
      if ((memory.badSpots.get(i) ?? 0) > world.tick) continue;
      const worth = score(f);
      if (worth !== null && safe(x, y)) found.push({x, y, worth});
    }
  }
  found.sort((a, b) => b.worth - a.worth || a.y - b.y || a.x - b.x);

  // The buildings it knows of: its own, and those of rivals it has seen.
  const known = [...census.buildings, ...ctx.sight.rivalBuildings(world)];
  const view = {map, buildings: known};
  const stores = storesOf(world, ctx.owner).map(b => doorIdx(world, b));
  for (const spot of found.slice(0, SPOTS_TRIED)) {
    const towards = homeOf(ctx);
    const f = {x: spot.x, y: spot.y, side};
    // Doors facing home make the shortest walks.
    const facings = ([0, 1, 2, 3] as const)
      .map(facing => {
        const door = doorTile(f, facing);
        return {facing, door, far: distanceTo({...door, side: 1}, towards)};
      })
      .sort((a, b) => a.far - b.far || a.facing - b.facing);
    // Where carriers could walk to from a store with the building standing:
    // it may stand on the only way to its own door.
    let reach: Uint8Array | undefined;
    for (const {facing, door} of facings) {
      if (placementProblem(view, ctx.owner, type, f.x, f.y, facing) !== null) {
        continue;
      }
      reach ??= reachWithout(world, stores, tilesOf(f, map.size));
      if (reach[tileIdx(door.x, door.y, map.size)] === 0) continue;
      return {x: f.x, y: f.y, facing};
    }
  }
  return null;
}

/** Whether a walker from tile `from` can get beside the tile at (x, y). */
function canGetNear(
  ctx: AiContext,
  from: number,
  x: number,
  y: number,
): boolean {
  const {map} = ctx.world;
  const open = nearestWalkable(map, x, y, 4);
  return open >= 0 && connected(ctx.world, from, open);
}

/** What on the land a building needs, as a test of one tile. */
function needs(
  map: GameMap,
  type: BuildingTypeId,
  sulfur: boolean,
): ((idx: number) => boolean) | null {
  const node =
    (kind: NodeId) =>
    (idx: number): boolean =>
      map.node[idx] === kind && map.nodeAmt[idx]! > 0;
  switch (type) {
    case B.woodcutter:
      return node(Node.tree);
    case B.quarry:
      return node(sulfur ? Node.sulfurVent : Node.rock);
    case B.harbour:
      return idx => isCoast(map, idx);
    case B.fishery:
      return node(Node.fish);
    case B.ironSandPit:
      return node(Node.ironSand);
    case B.ricePaddy:
      return idx =>
        map.terrain[idx] === Terrain.wetFlat && map.buildingAt[idx] === -1;
    default:
      return null;
  }
}

/**
 * The nearest place to home that has what a building needs and that the seat
 * has not had in sight: somewhere for a scout to go. The land is known from
 * the start, so this much it may know without having been. It reads the
 * whole map, so it is asked only when there is no ground to be found.
 */
export function unseenGroundFor(
  ctx: AiContext,
  type: BuildingTypeId,
  sulfur = false,
): Tile | null {
  const {map} = ctx.world;
  const wanted = needs(map, type, sulfur);
  if (!wanted) return null;
  const home = homeOf(ctx);
  const ours = ownSide(ctx);
  const {home: store} = ctx.census;
  const from = store ? doorIdx(ctx.world, store) : -1;
  let best: Tile | null = null;
  let nearest = AI_RESOURCE_REACH * AI_RESOURCE_REACH;
  for (let i = 0; i < map.node.length; i++) {
    if (!wanted(i)) continue;
    const x = i % map.size;
    const y = (i / map.size) | 0;
    const far = (x - home.x) ** 2 + (y - home.y) ** 2;
    if (far >= nearest || ctx.sight.explored(x, y) || !ours(x, y)) continue;
    // Somewhere nobody can walk to is no use, however near.
    if (from >= 0 && !canGetNear(ctx, from, x, y)) continue;
    nearest = far;
    best = {x, y};
  }
  return best;
}

/** The iron sand left under a pit, which stands on its own node. */
export function sandLeft(map: GameMap, b: Building): number {
  let n = 0;
  forEachFootprintTile(footprintOf(b), (x, y) => {
    const i = tileIdx(x, y, map.size);
    if (map.node[i] === Node.ironSand) n += map.nodeAmt[i]!;
  });
  return n;
}

/** Sulfur vents within a quarry's reach. */
export function ventsWithin(map: GameMap, b: Building): number {
  return countWithin(map, footprintOf(b), ROCK_REACH, i =>
    map.node[i] === Node.sulfurVent ? 1 : 0,
  );
}

/** Rock within a quarry's reach. */
export function rockWithin(map: GameMap, b: Building): number {
  return countWithin(map, footprintOf(b), ROCK_REACH, i =>
    map.node[i] === Node.rock ? 1 : 0,
  );
}
