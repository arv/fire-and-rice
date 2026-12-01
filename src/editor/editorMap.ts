import {tileCount, tileIdx} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import {resolveMapSize} from '../sim/create.ts';
import {LAND_HEIGHT, terrainDef} from '../sim/defs/terrain.ts';
import {placementProblem} from '../sim/footprint.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import {
  blankMap,
  inPlayArea,
  type GameMap,
  type PlayArea,
  type StartSpot,
} from '../sim/map.ts';
import {generateMap, startLayout} from '../sim/mapGen.ts';

/**
 * The editor's working state: a real GameMap (so every render class and the
 * play path consume it unchanged) plus what worldgen normally computes —
 * how many seats the map is built for and where they start.
 */
export interface EditorMapState {
  map: GameMap;
  /** 1..4 seats; starts.length === players. */
  players: number;
  starts: StartSpot[];
  name: string;
}

/**
 * An all-grass flat map ready to paint, starts on the default ring. `size`
 * asks for the PLAYABLE side; the grid carries the canonical scenery
 * margin around it (Warcraft-style, gridFor), all of it paintable — the
 * margin is real tiles the camera sees, just ground nothing may use.
 */
export function createBlankMap(opts: {
  size: number;
  players: number;
}): EditorMapState {
  const map = blankMap(resolveMapSize(opts.size));
  map.height.fill(LAND_HEIGHT);
  const players = Math.max(1, Math.min(4, opts.players | 0));
  return {map, players, starts: defaultStarts(map, players), name: 'Untitled'};
}

/** A generated map to start editing from. */
export function createGeneratedMap(opts: {
  size: number;
  players: number;
  seed: number;
}): EditorMapState {
  const players = Math.max(1, Math.min(4, opts.players | 0));
  const generated = generateMap(
    new Rng(opts.seed | 0),
    resolveMapSize(opts.size),
    players,
  );
  return {...generated, players, name: 'Untitled'};
}

/** Where a fresh map's headquarters stand: where the generator would put
 * them. */
export function defaultStarts(area: PlayArea, players: number): StartSpot[] {
  if (players <= 1) {
    const mid = area.size / 2;
    return [{x: mid - 2, y: mid - 2}];
  }
  return startLayout(area.play, players);
}

/** Headquarters footprint side (a start is its 3×3 origin). */
const START_W = 3;

/**
 * Can a headquarters stand here? By the game's own placement rules, with a
 * one-tile ring inside the playable area. The editor's start marker and
 * validateForPlay both ask here.
 */
export function startSpotLegal(map: GameMap, s: StartSpot): boolean {
  if (
    !inPlayArea(map, s.x - 1, s.y - 1) ||
    !inPlayArea(map, s.x + START_W, s.y + START_W)
  ) {
    return false;
  }
  return (
    placementProblem(
      {map, buildings: []},
      0,
      BuildingTypeId.headquarters,
      s.x,
      s.y,
    ) === null
  );
}

/** Blocking problems that must be fixed before Play. */
export function validateForPlay(state: EditorMapState): string[] {
  const {map, players, starts} = state;
  const problems: string[] = [];
  if (starts.length !== players) {
    problems.push(
      `The map is set for ${players} player(s) but has ${starts.length} start(s)`,
    );
  }
  starts.forEach((s, p) => {
    if (!startSpotLegal(map, s)) {
      problems.push(
        `Player ${p + 1}'s start needs a level, empty 3×3 with a free door inside the playable area`,
      );
    }
  });
  for (let a = 0; a < starts.length; a++) {
    for (let b = a + 1; b < starts.length; b++) {
      const dx = Math.abs(starts[a]!.x - starts[b]!.x);
      const dy = Math.abs(starts[a]!.y - starts[b]!.y);
      if (Math.max(dx, dy) < START_W + 2) {
        problems.push(
          `Player ${a + 1} and player ${b + 1} start on top of each other`,
        );
      }
    }
  }

  // Rivals must share a landmass, or a conquest match can never end.
  // Terrain only: standing timber can be felled.
  if (problems.length === 0 && starts.length > 1) {
    const size = map.size;
    const seen = new Uint8Array(tileCount(size));
    const first = starts[0]!;
    const queue = [tileIdx(first.x + 1, first.y + 1, size)];
    seen[queue[0]!] = 1;
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head]!;
      const x = i % size;
      const y = (i / size) | 0;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1],
      ] as const) {
        if (!inPlayArea(map, nx, ny)) continue;
        const n = tileIdx(nx, ny, size);
        if (seen[n] || !terrainDef(map.terrain[n]!).walkable) continue;
        seen[n] = 1;
        queue.push(n);
      }
    }
    starts.forEach((s, p) => {
      if (p > 0 && !seen[tileIdx(s.x + 1, s.y + 1, size)]) {
        problems.push(
          `Player ${p + 1}'s start is cut off from player 1. Bridge the land`,
        );
      }
    });
  }
  return problems;
}
