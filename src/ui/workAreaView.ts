/**
 * What a movable work area (sim/workArea.ts) would give where it is centred:
 * the tiles it would work, which light up while it is moved, and the rate to
 * expect. Worked out from the client's mirror of the map, which holds only
 * what the seat knows.
 */
import type {BuildingSnap, MapSnapshot} from '../protocol/messages';
import {tileIdx} from '../shared/grid.ts';
import {
  buildingDef,
  FIELD_MIN_WORK_TICKS,
  FORESTER_PLANT_TICKS,
} from '../sim/defs/buildings';
import {goodDef, goodEntries, NO_GOOD} from '../sim/defs/goods';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {doorTile, footprintOf} from '../sim/footprint';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import type {GoodId, NodeId} from '../sim/ids/types';
import {doorTiles, treeGround} from '../sim/systems/nature';
import {
  forEachReachTile,
  roomForTree,
  walkExtraTicks,
  workCentre,
} from '../sim/workArea';

/** Where the player is putting a work area: under the pointer while it is
 * dragged, and then as ordered until the sim answers (a paused one does not
 * for as long as it is paused). */
export interface WorkAim {
  buildingId: number;
  x: number;
  y: number;
  moving: boolean;
  /** The pointer is past the farthest the area may go. */
  clamped: boolean;
  /** The building's `workX` and `workY` before the order. */
  was: {workX: number; workY: number};
}

/** A building with its area where the player is putting it. */
export function aimedBuilding(
  b: BuildingSnap,
  aim: WorkAim | null,
): BuildingSnap {
  if (aim?.buildingId !== b.id) return b;
  const home = aim.x === b.x && aim.y === b.y;
  return {...b, workX: home ? -1 : aim.x, workY: home ? -1 : aim.y};
}

export interface WorkView {
  map: MapSnapshot;
  buildings: Iterable<BuildingSnap>;
}

/** What bears on how long a cycle takes just now. */
export interface WorkPace {
  winter: boolean;
  /** 0.1 = a shrine or temple makes it 10% faster. */
  bonus: number;
}

export interface WorkPreview {
  /** What it would gather, or NO_GOOD for a forester, who plants. */
  good: GoodId | typeof NO_GOOD;
  /** Every tile it covers that there is work on. */
  tiles: number[];
  /** How many of them hold what it takes first. */
  count: number;
  /** Loads (or saplings) a minute over those, carriers keeping up. */
  perMinute: number;
  /** A quarry's second choice, once the first runs out. */
  after: {good: GoodId; count: number} | null;
}

/** The walkable tiles there is a way to from a building's door. */
function reachedFrom(view: WorkView, b: BuildingSnap): Uint8Array {
  const {map} = view;
  const {size} = map;
  const seen = new Uint8Array(size * size);
  const door = doorTile(footprintOf(b), b.facing);
  const open = [tileIdx(door.x, door.y, size)];
  seen[open[0]!] = 1;
  while (open.length > 0) {
    const at = open.pop()!;
    const x = at % size;
    for (const to of [
      x > 0 ? at - 1 : -1,
      x < size - 1 ? at + 1 : -1,
      at - size,
      at + size,
    ]) {
      if (to < 0 || to >= seen.length || seen[to] || map.blocked[to]) continue;
      seen[to] = 1;
      open.push(to);
    }
  }
  return seen;
}

function canGetBeside(size: number, seen: Uint8Array, idx: number): boolean {
  let found = false;
  const at = {x: idx % size, y: (idx / size) | 0};
  forEachReachTile(size, at, 1, (_x, _y, i) => (found ||= seen[i] === 1));
  return found;
}

/** Those of `nodes` there is a way to: now, or, for what is cleared away
 * as it is taken, once the ones in front of it are. */
function workable(
  size: number,
  seen: Uint8Array,
  node: NodeId,
  nodes: readonly number[],
): number[] {
  const found = nodes.filter(idx => canGetBeside(size, seen, idx));
  if (node !== Node.tree && node !== Node.rock) return found;
  const behind = new Set(nodes);
  for (const idx of found) behind.delete(idx);
  // `found` grows as it is walked.
  for (const idx of found) {
    const at = {x: idx % size, y: (idx / size) | 0};
    forEachReachTile(size, at, 1, (_x, _y, i) => {
      if (behind.delete(i)) found.push(i);
    });
  }
  return found;
}

/** Cycles a minute over targets, each of which takes `ticks` and its walk. */
function rate(
  b: BuildingSnap,
  size: number,
  tiles: readonly number[],
  ticks: number,
  pace: WorkPace,
): number {
  if (tiles.length === 0) return 0;
  const paced = Math.max(1, Math.round(ticks / (1 + pace.bonus)));
  let total = 0;
  for (const idx of tiles) {
    total += paced + walkExtraTicks(b, idx % size, (idx / size) | 0);
  }
  return (60 * TICKS_PER_SECOND * tiles.length) / total;
}

/** The preview for a building whose area can be moved, else null. */
export function workPreview(
  view: WorkView,
  b: BuildingSnap,
  pace: WorkPace,
): WorkPreview | null {
  const def = buildingDef(b.type);
  if (!def.movableArea) return null;
  const {map} = view;
  const {size} = map;
  const seen = reachedFrom(view, b);
  const covered: number[] = [];
  forEachReachTile(size, workCentre(b), def.radius, (_x, _y, idx) =>
    covered.push(idx),
  );
  if (b.type === BuildingTypeId.forester) {
    const doors = doorTiles(size, view.buildings);
    const tiles = covered.filter(
      idx =>
        seen[idx] &&
        treeGround(map, idx) &&
        !doors.has(idx) &&
        roomForTree(map, idx),
    );
    const ticks = Math.max(FORESTER_PLANT_TICKS, FIELD_MIN_WORK_TICKS);
    return {
      good: NO_GOOD,
      tiles,
      count: tiles.length,
      perMinute: rate(b, size, tiles, ticks, pace),
      after: null,
    };
  }
  const found = def.recipes.map(recipe => {
    const node: NodeId = recipe.gather!.node;
    const tiles = workable(
      size,
      seen,
      node,
      covered.filter(
        idx => map.node[idx] === node && map.buildingAt[idx] === -1,
      ),
    );
    const [good, each] = goodEntries(recipe.outputs)[0]!;
    const ticks = (pace.winter && recipe.winterTicks) || recipe.ticks;
    return {good, each, tiles, ticks};
  });
  const some = found.filter(f => f.tiles.length > 0);
  const first = some[0] ?? found[0]!;
  const next = some[1];
  return {
    good: first.good,
    tiles: some.flatMap(f => f.tiles),
    count: first.tiles.length,
    perMinute: first.each * rate(b, size, first.tiles, first.ticks, pace),
    after: next ? {good: next.good, count: next.tiles.length} : null,
  };
}

const THINGS: Partial<Record<NodeId, [string, string]>> = {
  [Node.tree]: ['tree', 'trees'],
  [Node.rock]: ['rock', 'rocks'],
  [Node.sulfurVent]: ['sulfur vent', 'sulfur vents'],
  [Node.fish]: ['fishing ground', 'fishing grounds'],
};

function counted(count: number, [one, many]: [string, string]): string {
  return `${count} ${count === 1 ? one : many}`;
}

function goodWords(good: GoodId): string {
  const name = goodDef(good).name.toLowerCase();
  return name === 'log' ? 'logs' : name;
}

function thingOf(type: BuildingSnap['type'], good: GoodId): [string, string] {
  const recipe = buildingDef(type).recipes.find(
    r => goodEntries(r.outputs)[0]![0] === good,
  );
  return THINGS[recipe!.gather!.node]!;
}

/** The panel's two lines about an area. */
export function workWords(
  b: BuildingSnap,
  preview: WorkPreview,
): {rate: string; holds: string} {
  const centre = workCentre(b);
  const away = Math.round(Math.hypot(centre.x - b.x, centre.y - b.y));
  const where =
    away === 0
      ? 'Round the building.'
      : `Centred ${away} ${away === 1 ? 'tile' : 'tiles'} away.`;
  const a = preview.perMinute.toFixed(1);
  if (preview.good === NO_GOOD) {
    return {
      rate:
        preview.count > 0
          ? `Plants about ${a} trees a minute`
          : 'Nowhere to plant in it',
      holds: `${counted(preview.count, ['free spot', 'free spots'])}. ${where}`,
    };
  }
  if (preview.count === 0) {
    const things = buildingDef(b.type).recipes.map(
      r => THINGS[r.gather!.node]![1],
    );
    return {rate: `No ${things.join(' or ')} in it`, holds: where};
  }
  const holds = counted(preview.count, thingOf(b.type, preview.good));
  const after = preview.after
    ? `, then ${counted(preview.after.count, thingOf(b.type, preview.after.good))}`
    : '';
  return {
    rate: `About ${a} ${goodWords(preview.good)} a minute`,
    holds: `${holds}${after}. ${where}`,
  };
}
