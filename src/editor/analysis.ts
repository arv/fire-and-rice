/**
 * Whether a map can be played and whether it is fair. Errors stop a
 * play-test; warnings never do, so that a map may be unfair on purpose.
 * Every number here is a guess, set so that generated maps raise no warning.
 */
import {tileCount} from '../shared/grid.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen.ts';
import {terrainDef} from '../sim/defs/terrain.ts';
import {
  FACE_EAST,
  FACE_NORTH,
  FACE_SOUTH,
  FACE_WEST,
  footprintContains,
  placementProblem,
} from '../sim/footprint.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../sim/ids/types.ts';
import {inPlayArea, playMax, playMin, type StartSpot} from '../sim/map.ts';
import {
  startSpotLegal,
  validateForPlay,
  type EditorMapState,
} from './editorMap.ts';
import {foldBasis, rotatePoint, rotateStart} from './symmetry.ts';

/** How far a seat's own ground reaches, in tiles of walking. */
export const NEAR = 48;

/** The walking distance in tiles from a start to every tile, over the ground
 * alone (timber can be felled and rock dug out); Infinity if cut off. */
export function walkFrom(
  state: EditorMapState,
  start: StartSpot,
): Float32Array {
  const {map} = state;
  const {size} = map;
  const cost = new Int32Array(tileCount(size)).fill(-1);
  // Costs of 10 a straight step and 14 a diagonal one, in buckets.
  const buckets: number[][] = [];
  const reach = (i: number, c: number): void => {
    if (cost[i] !== -1 && cost[i]! <= c) return;
    cost[i] = c;
    (buckets[c] ??= []).push(i);
  };
  const open = (x: number, y: number): boolean =>
    inPlayArea(map, x, y) && terrainDef(map.terrain[y * size + x]!).walkable;
  if (open(start.x + 1, start.y + 1)) {
    reach((start.y + 1) * size + start.x + 1, 0);
  }
  for (let c = 0; c < buckets.length; c++) {
    for (const i of buckets[c] ?? []) {
      if (cost[i] !== c) continue;
      const x = i % size;
      const y = (i / size) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx === 0 && dy === 0) || !open(x + dx, y + dy)) continue;
          // No cutting corners, as walkers cannot.
          if (dx !== 0 && dy !== 0 && !(open(x + dx, y) && open(x, y + dy))) {
            continue;
          }
          reach(i + dy * size + dx, c + (dx !== 0 && dy !== 0 ? 14 : 10));
        }
      }
    }
  }
  const out = new Float32Array(cost.length).fill(Infinity);
  for (let i = 0; i < cost.length; i++) {
    if (cost[i]! >= 0) out[i] = cost[i]! / 10;
  }
  return out;
}

/** A kind of building that only some ground takes. */
export type SiteKind = 'paddy' | 'tea' | 'harbour' | 'fishery' | 'ironPit';

export const SITE_BUILDINGS: Readonly<Record<SiteKind, BuildingType>> = {
  paddy: BuildingTypeId.ricePaddy,
  tea: BuildingTypeId.teaPlantation,
  harbour: BuildingTypeId.harbour,
  fishery: BuildingTypeId.fishery,
  ironPit: BuildingTypeId.ironSandPit,
};

const FACINGS = [FACE_SOUTH, FACE_WEST, FACE_NORTH, FACE_EAST] as const;

/** A place a building may stand, by its top-left tile. */
export interface Site {
  x: number;
  y: number;
  side: number;
}

/**
 * Every place a building of this kind could stand, with its door on any side,
 * by the game's own placement rules and clear of the headquarters. A fishery
 * site also has fish within its fisher's reach.
 */
export function sitesFor(state: EditorMapState, kind: SiteKind): Site[] {
  const {map} = state;
  const type = SITE_BUILDINGS[kind];
  const def = buildingDef(type);
  const side = def.size;
  const fishReach = def.recipes[0]?.gather?.radius ?? 0;
  const view = {map, buildings: []};
  const headquarters = state.starts.map(s => ({x: s.x, y: s.y, side: 3}));
  const fishNear = (x: number, y: number): boolean => {
    for (let ty = y - fishReach; ty < y + side + fishReach; ty++) {
      for (let tx = x - fishReach; tx < x + side + fishReach; tx++) {
        if (
          inPlayArea(map, tx, ty) &&
          map.node[ty * map.size + tx] === Node.fish
        ) {
          return true;
        }
      }
    }
    return false;
  };
  // The tiles a site must stand on or beside, to skip the rest quickly.
  const hopeless = (x: number, y: number): boolean => {
    const t = map.terrain[y * map.size + x];
    if (kind === 'paddy') return t !== Terrain.wetFlat;
    if (kind === 'tea') return t !== Terrain.hillside;
    if (kind === 'ironPit') return map.node[y * map.size + x] !== Node.ironSand;
    return false;
  };
  const out: Site[] = [];
  const lo = playMin(map);
  const hi = playMax(map) - side;
  for (let y = lo; y <= hi; y++) {
    for (let x = lo; x <= hi; x++) {
      if (hopeless(x, y)) continue;
      const covers = headquarters.some(
        h =>
          x < h.x + h.side &&
          h.x < x + side &&
          y < h.y + h.side &&
          h.y < y + side,
      );
      if (covers) continue;
      const stands = FACINGS.some(
        facing => placementProblem(view, 0, type, x, y, facing) === null,
      );
      if (!stands) continue;
      if (kind === 'fishery' && !fishNear(x, y)) continue;
      out.push({x, y, side});
    }
  }
  return out;
}

/** The tiles any of these sites would cover. */
export function siteTiles(size: number, sites: readonly Site[]): number[] {
  const tiles = new Set<number>();
  for (const s of sites) {
    for (let y = s.y; y < s.y + s.side; y++) {
      for (let x = s.x; x < s.x + s.side; x++) tiles.add(y * size + x);
    }
  }
  return [...tiles];
}

/** The walk to the nearest tile of a site, or Infinity. */
function walkToSite(walk: Float32Array, size: number, s: Site): number {
  let best = Infinity;
  // Its own tiles and the ring round it: a pit may stand where nobody walks
  // across, and carriers only need the door.
  for (let y = s.y - 1; y <= s.y + s.side; y++) {
    for (let x = s.x - 1; x <= s.x + s.side; x++) {
      best = Math.min(best, walk[y * size + x] ?? Infinity);
    }
  }
  return best;
}

/** How many of these sites fit side by side without overlapping: the usual
 * greedy pick, in reading order, so a close count rather than the most. */
function fitting(sites: readonly Site[]): number {
  const taken: Site[] = [];
  for (const s of sites) {
    const clash = taken.some(t =>
      footprintContains(
        {x: t.x - s.side + 1, y: t.y - s.side + 1, side: s.side * 2 - 1},
        s.x,
        s.y,
      ),
    );
    if (!clash) taken.push(s);
  }
  return taken.length;
}

export interface Metric {
  key: string;
  name: string;
  /** What each seat has within NEAR, in seat order. */
  values: number[];
  /** Fewer than this near a start is warned about (0 = never). */
  least: number;
}

export interface Check {
  level: 'error' | 'warning';
  text: string;
}

export interface Report {
  checks: Check[];
  metrics: Metric[];
}

const NODE_METRICS: readonly {
  key: string;
  name: string;
  node: number;
  least: number;
}[] = [
  {key: 'trees', name: 'Trees', node: Node.tree, least: 40},
  {key: 'rock', name: 'Rock', node: Node.rock, least: 3},
  {key: 'iron', name: 'Iron sand', node: Node.ironSand, least: 1},
  {key: 'sulfur', name: 'Sulfur vents', node: Node.sulfurVent, least: 1},
  {key: 'fish', name: 'Fish stocks', node: Node.fish, least: 0},
];

const SITE_METRICS: readonly {key: SiteKind; name: string; least: number}[] = [
  {key: 'paddy', name: 'Paddy fields', least: 2},
  {key: 'tea', name: 'Tea fields', least: 1},
  {key: 'fishery', name: 'Fishery spots', least: 0},
];

/** How far from the walkable ground a node still counts: a fisher or a quarry
 * works a few tiles from its door. */
const NODE_SLACK = 4;

/** Whether the seats' counts differ enough to be worth saying. Three seats
 * can only be close on a square grid, so they are held to less. */
export function unequal(values: readonly number[]): boolean {
  const most = Math.max(...values);
  const least = Math.min(...values);
  const slack = values.length === 3 ? 0.4 : 0.15;
  return most - least > Math.max(1, most * slack);
}

function nodeCounts(
  state: EditorMapState,
  walks: readonly Float32Array[],
  node: number,
): number[] {
  const {map} = state;
  const {size} = map;
  const tiles: number[] = [];
  for (let i = 0; i < map.node.length; i++) {
    if (map.node[i] === node && inPlayArea(map, i % size, (i / size) | 0)) {
      tiles.push(i);
    }
  }
  return walks.map(walk => {
    let n = 0;
    for (const i of tiles) {
      const x = i % size;
      const y = (i / size) | 0;
      let near = walk[i]! <= NEAR;
      for (let dy = -NODE_SLACK; !near && dy <= NODE_SLACK; dy++) {
        for (let dx = -NODE_SLACK; !near && dx <= NODE_SLACK; dx++) {
          near = (walk[(y + dy) * size + x + dx] ?? Infinity) <= NEAR;
        }
      }
      if (near) n++;
    }
    return n;
  });
}

/** The share of playable tiles that differ from the tile a seat's turn away. */
export function asymmetry(state: EditorMapState): number {
  const {map, players} = state;
  if (players < 2) return 0;
  const {size} = map;
  const step = foldBasis(players)[1]!;
  let differ = 0;
  let total = 0;
  for (let y = playMin(map); y < playMax(map); y++) {
    for (let x = playMin(map); x < playMax(map); x++) {
      const p = rotatePoint(x + 0.5, y + 0.5, size, step);
      const tx = Math.floor(p.x);
      const ty = Math.floor(p.y);
      // A third of a turn takes the play square's corners outside it.
      if (!inPlayArea(map, tx, ty)) continue;
      total++;
      const a = y * size + x;
      const b = ty * size + tx;
      if (
        map.terrain[a] !== map.terrain[b] ||
        map.sea[a] !== map.sea[b] ||
        map.node[a] !== map.node[b] ||
        map.nodeAmt[a] !== map.nodeAmt[b] ||
        Math.abs(map.height[a]! - map.height[b]!) > 0.05
      ) {
        differ++;
      }
    }
  }
  return total === 0 ? 0 : differ / total;
}

/** The most a map may differ from its own turn before it is warned about.
 * Three seats can only come close on a square grid. */
export function asymmetryAllowed(players: number): number {
  return players === 3 ? 0.25 : 0.001;
}

/** Whether every start is a turn of the first, within a tile or two. */
function startsTurned(state: EditorMapState): boolean {
  const {starts, players, map} = state;
  const slack = players === 3 ? 2 : 0;
  return Array.from({length: players - 1}, (_, k) => k + 1).every(turn => {
    const at = rotateStart(starts[0]!, map.size, turn, players);
    return starts.some(
      s => Math.abs(s.x - at.x) <= slack && Math.abs(s.y - at.y) <= slack,
    );
  });
}

const seatName = (seat: number): string => `Player ${seat + 1}`;

export function analyse(state: EditorMapState): Report {
  const {map, players} = state;
  const errors: Check[] = validateForPlay(state).map(text => ({
    level: 'error',
    text,
  }));
  const warnings: Check[] = [];
  const warn = (text: string): void =>
    void warnings.push({level: 'warning', text});

  const standard = MAP_SIZE_BY_SEATS[players]!;
  if (players > 1 && map.play !== standard) {
    warn(
      `${players}-player maps are ${standard} tiles a side; this one is ${map.play}.`,
    );
  }

  const walks = state.starts.map(s => walkFrom(state, s));
  // Where a headquarters cannot stand, its error says enough: what that seat
  // lacks from there would only bury it.
  const sound = state.starts.map(s => startSpotLegal(map, s));
  const allSound = sound.every(s => s);
  const metrics: Metric[] = NODE_METRICS.map(m => ({
    key: m.key,
    name: m.name,
    least: m.least,
    values: nodeCounts(state, walks, m.node),
  }));
  for (const m of SITE_METRICS) {
    const sites = sitesFor(state, m.key);
    metrics.push({
      key: m.key,
      name: m.name,
      least: m.least,
      values: walks.map(walk =>
        fitting(sites.filter(s => walkToSite(walk, map.size, s) <= NEAR)),
      ),
    });
  }

  for (const m of metrics) {
    m.values.forEach((v, seat) => {
      if (sound[seat] && v < m.least) {
        warn(
          v === 0
            ? `${seatName(seat)} has no ${m.name.toLowerCase()} within ${NEAR} tiles' walk.`
            : `${seatName(seat)} has only ${v} ${m.name.toLowerCase()} within ${NEAR} tiles' walk.`,
        );
      }
    });
  }
  const food = (key: string): number[] =>
    metrics.find(m => m.key === key)!.values;
  walks.forEach((_, seat) => {
    if (
      sound[seat] &&
      food('paddy')[seat] === 0 &&
      food('fishery')[seat] === 0
    ) {
      warn(
        `${seatName(seat)} has no food nearby: no paddy field and no fishery spot.`,
      );
    }
  });

  // A harbour is a long way from most homes, so any shore it can walk to counts.
  if (map.sea.includes(1)) {
    const harbours = sitesFor(state, 'harbour');
    walks.forEach((walk, seat) => {
      if (
        sound[seat] &&
        !harbours.some(s => walkToSite(walk, map.size, s) < Infinity)
      ) {
        warn(`${seatName(seat)} can reach no place for a harbour.`);
      }
    });
  } else {
    warn('There is no sea, so nobody can build a harbour or buy saltpetre.');
  }

  if (players > 1) {
    for (const m of metrics) {
      if (allSound && m.key !== 'fishery' && unequal(m.values)) {
        warn(`${m.name} within reach are unequal: ${m.values.join(', ')}.`);
      }
    }
    const off = asymmetry(state);
    if (off > asymmetryAllowed(players)) {
      const share = off < 0.01 ? 'under 1' : String(Math.round(off * 100));
      warn(
        `The ground is not symmetric: ${share}% of tiles differ from the next seat's.`,
      );
    }
    if (!startsTurned(state)) {
      warn('The starts are not turns of each other about the middle.');
    }
  }
  return {checks: [...errors, ...warnings], metrics};
}
