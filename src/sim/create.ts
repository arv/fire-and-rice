/** Making a new world from a recipe. */
import {DEFAULT_MAP_SIZE, MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid.ts';
import {Rng} from '../shared/rng.ts';
import {
  SMITHY_DEFAULTS,
  START_ASHIGARU,
  START_SETTLERS,
  START_STOCK,
} from './defs/economy.ts';
import {MAP_SIZE_BY_SEATS} from './defs/mapGen.ts';
import {
  MISSION_SEAT,
  missionDef,
  type MissionSetup,
} from './defs/missions.ts';
import {doorTile, FACE_SOUTH, placementProblem} from './footprint.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as Match from './ids/matchStateEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as Tier from './ids/tierIdEnum.ts';
import {NO_ID} from './ids/types.ts';
import type {
  DifficultyId,
  PlayerKind as Kind,
  UnitTypeId as UnitType,
} from './ids/types.ts';
import * as UnitTypeId from './ids/unitTypeIdEnum.ts';
import type {StartSpot, GameMap} from './map.ts';
import {parseMapData, type MapFile} from './mapFile.ts';
import {generateMap} from './mapGen.ts';
import {SYSTEMS} from './systems/index.ts';
import {
  placeBuilding,
  spawnUnit,
  walkableTilesNear,
  type Building,
  type World,
} from './world.ts';

export interface WorldConfig {
  seed: number;
  /** 1 to 4 seats; the index is the seat's id. */
  players: {kind: Kind; difficulty?: DifficultyId}[];
  /** Computer seats that name no difficulty play at this one. */
  difficulty?: DifficultyId;
  /** The match setting "conquest only". Default false: conquest and
   * prestige. */
  conquestOnly?: boolean;
  /** Admin commands are honoured. Default true; networked games say false. */
  adminEnabled?: boolean;
  /** Playable side in tiles, for generated maps. */
  mapSize?: number;
  /** A campaign mission (defs/missions.ts). */
  mission?: number;
}

/** The side a size request becomes: clamped, and even so that the middle of
 * the map falls between tiles. */
export function resolveMapSize(mapSize: number | undefined): number {
  const size = (mapSize ?? DEFAULT_MAP_SIZE) | 0;
  return Math.min(MAX_MAP_SIZE, Math.max(MIN_MAP_SIZE, size)) & ~1;
}

/** A world with this map and these seats and nothing on it: no buildings,
 * no units. createWorld builds on it, and so do tests and the editor. */
export function emptyWorld(
  config: WorldConfig,
  map: GameMap,
  starts: readonly StartSpot[],
  rngState: number = config.seed | 0,
): World {
  const mission =
    config.mission === undefined ? undefined : missionDef(config.mission);
  return {
    tick: 0,
    rngState,
    nextId: 1,
    map,
    units: new Map(),
    buildings: new Map(),
    players: config.players.map((p, id) => ({
      id,
      kind: p.kind,
      alive: true,
      tier: Tier.village,
      difficulty:
        p.kind === PlayerKind.ai ? (p.difficulty ?? config.difficulty ?? 0) : 0,
      economyPolicy: 0,
      warriorPolicy: 0,
      prestige: 0,
      smithy: SMITHY_DEFAULTS.map(t => ({...t})),
      priceCut: {},
      lord: NO_ID,
      fallenTick: NO_ID,
      surrendered: false,
      offers: [],
    })),
    starts: starts.map(s => ({x: s.x, y: s.y})),
    outcome: {
      state: Match.playing,
      winner: NO_ID,
      conquestOnly: config.conquestOnly ?? false,
      countdownBy: NO_ID,
      countdownEnd: NO_ID,
    },
    admin: {enabled: config.adminEnabled ?? true, instantBuild: false},
    missionId: mission ? config.mission! : NO_ID,
    objectivesDone: mission ? mission.objectives.map(() => false) : [],
    slices: new Map(
      SYSTEMS.flatMap(s => s.slices ?? []).map(s => [s.name, s.init()]),
    ),
    pendingDeltas: [],
    pendingEvents: [],
    cache: new Map(),
    mapRevision: 0,
  };
}

/** Stand `count` units on free tiles near (x, y). */
function muster(
  world: World,
  kind: UnitType,
  owner: number,
  x: number,
  y: number,
  count: number,
): void {
  const {size} = world.map;
  // Skip tiles somebody already stands on, so the opening reads as a crowd.
  const taken = new Set<number>();
  for (const u of world.units.values()) {
    taken.add(Math.floor(u.y) * size + Math.floor(u.x));
  }
  const free = walkableTilesNear(world.map, x, y, count + taken.size).filter(
    idx => !taken.has(idx),
  );
  for (const idx of free.slice(0, count)) {
    spawnUnit(world, kind, owner, (idx % size) + 0.5, ((idx / size) | 0) + 0.5);
  }
}

/**
 * What a mission has standing when it opens. A map that has changed under
 * its mission must not boot with a building on water or in a wall, so a bad
 * spot is an error.
 */
function prebuild(
  world: World,
  setup: MissionSetup,
  owner: number,
  start: StartSpot,
): void {
  for (const {type, dx, dy, facing = FACE_SOUTH} of setup.buildings ?? []) {
    const x = start.x + dx;
    const y = start.y + dy;
    const view = {map: world.map, buildings: world.buildings.values()};
    const problem = placementProblem(view, owner, type, x, y, facing);
    if (problem) {
      throw new Error(`building ${type} at ${dx},${dy}: ${problem}`);
    }
    placeBuilding(world, type, owner, x, y, {built: true, facing});
  }
}

/** A seat's opening: the headquarters with its stock, settlers and
 * ashigaru in front of it, and in a mission whatever else stands. */
function settle(
  world: World,
  owner: number,
  start: StartSpot,
  setup: MissionSetup = {},
): Building {
  const hq = placeBuilding(
    world,
    BuildingTypeId.headquarters,
    owner,
    start.x,
    start.y,
    {built: true},
  );
  hq.stock = {...(setup.stock ?? START_STOCK)};
  prebuild(world, setup, owner, start);
  const door = doorTile({x: start.x, y: start.y, side: 3}, FACE_SOUTH);
  const {settlers = START_SETTLERS, ashigaru = START_ASHIGARU} = setup;
  muster(world, UnitTypeId.settler, owner, door.x, door.y + 2, settlers);
  muster(world, UnitTypeId.ashigaru, owner, door.x, door.y + 5, ashigaru);
  return hq;
}

/**
 * A new world. A mission's ground is authored, so its caller passes the map
 * file (createWorldAsync fetches it); every other world is generated from
 * the seed.
 */
export function createWorld(
  seedOrConfig: number | WorldConfig,
  mapFile?: MapFile,
): World {
  const config: WorldConfig =
    typeof seedOrConfig === 'number'
      ? {seed: seedOrConfig, players: [{kind: PlayerKind.human}]}
      : seedOrConfig;
  const rng = new Rng(config.seed | 0);
  let map: GameMap;
  let starts: StartSpot[];
  if (config.mission !== undefined && !mapFile) {
    throw new Error(
      `mission ${config.mission} needs its map: boot through createWorldAsync`,
    );
  }
  if (mapFile) {
    const authored = parseMapData(mapFile);
    if (authored.players !== config.players.length) {
      throw new Error(
        `the map seats ${authored.players}, not ${config.players.length}`,
      );
    }
    ({map, starts} = authored);
  } else {
    ({map, starts} = generateMap(
      rng,
      resolveMapSize(
        config.mapSize ?? MAP_SIZE_BY_SEATS[config.players.length],
      ),
      config.players.length,
    ));
  }
  const world = emptyWorld(config, map, starts, rng.state);
  const setup = missionDef(world.missionId)?.setup;
  starts.forEach((start, owner) =>
    settle(world, owner, start, owner === MISSION_SEAT ? setup : undefined),
  );
  // Nobody has a mirror yet; the first snapshot carries the whole map.
  world.pendingDeltas.length = 0;
  return world;
}

/** createWorld, fetching a mission's map first. */
export async function createWorldAsync(config: WorldConfig): Promise<World> {
  if (config.mission === undefined) return createWorld(config);
  const mission = missionDef(config.mission);
  if (!mission) throw new Error(`no mission ${config.mission}`);
  return createWorld(config, await mission.loadMap());
}
