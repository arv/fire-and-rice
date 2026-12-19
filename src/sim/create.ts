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
  type MissionDef,
  type MissionSetup,
} from './defs/missions.ts';
import {minutes} from './defs/time.ts';
import {homeLayout, omenDef} from './defs/variety.ts';
import {doorTile, FACE_SOUTH, placementProblem} from './footprint.ts';
import * as BuildingTypeId from './ids/buildingTypeIdEnum.ts';
import * as Good from './ids/goodIdEnum.ts';
import * as Match from './ids/matchStateEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as Tier from './ids/tierIdEnum.ts';
import {NO_ID} from './ids/types.ts';
import type {DifficultyId, PlayerKind as Kind} from './ids/types.ts';
import * as UnitTypeId from './ids/unitTypeIdEnum.ts';
import type {StartSpot, GameMap} from './map.ts';
import {parseMapData, type MapFile} from './mapFile.ts';
import {generateMap} from './mapGen.ts';
import {muster, musterBand} from './muster.ts';
import {enterGarrison} from './systems/garrisons.ts';
import {SYSTEMS} from './systems/index.ts';
import {getSlice} from './systems/system.ts';
import {resolveVariety, varietySlice} from './systems/variety.ts';
import {placeBuilding, type World} from './world.ts';

export interface WorldConfig {
  seed: number;
  /** 1 to 4 seats; the index is the seat's id. */
  players: {kind: Kind; difficulty?: DifficultyId}[];
  /** Computer seats that name no difficulty play at this one. */
  difficulty?: DifficultyId;
  /** The match setting "conquest only". Default false: conquest and
   * prestige. */
  conquestOnly?: boolean;
  /** The match setting "time limit": at this many minutes the seat in the
   * running with the most prestige wins. None by default, and none in a
   * match that prestige cannot win or in a mission. */
  deadlineMinutes?: number;
  /** Admin commands are honoured. Default true; networked games say false. */
  adminEnabled?: boolean;
  /** Playable side in tiles, for generated maps. */
  mapSize?: number;
  /** A campaign mission (defs/missions.ts). */
  mission?: number;
  /** Generated maps: the home layout, by key or "random" (defs/variety.ts).
   * Default the classic valley. */
  home?: string;
  /** Generated maps: the omens, by key, or "random". Default none. */
  omens?: readonly string[] | 'random';
}

/** The side a size request becomes: clamped, and even so that the middle of
 * the map falls between tiles. */
export function resolveMapSize(mapSize: number | undefined): number {
  const size = (mapSize ?? DEFAULT_MAP_SIZE) | 0;
  return Math.min(MAX_MAP_SIZE, Math.max(MIN_MAP_SIZE, size)) & ~1;
}

/** The tick a match's time limit falls due, or -1 for none. A match of one
 * seat has nobody to lead, and ends only when that seat is out. */
function deadlineOf(config: WorldConfig, isMission: boolean): number {
  const limit = config.deadlineMinutes;
  if (
    isMission ||
    config.conquestOnly ||
    config.players.length < 2 ||
    limit === undefined ||
    limit <= 0
  ) {
    return NO_ID;
  }
  return minutes(limit);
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
    tick: mission?.startTick ?? 0,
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
      deadline: deadlineOf(config, mission !== undefined),
      byDeadline: false,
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
  for (const spec of setup.buildings ?? []) {
    const {type, dx, dy, facing = FACE_SOUTH} = spec;
    const x = start.x + dx;
    const y = start.y + dy;
    const view = {map: world.map, buildings: world.buildings.values()};
    const problem = placementProblem(view, owner, type, x, y, facing);
    if (problem) {
      throw new Error(`building ${type} at ${dx},${dy}: ${problem}`);
    }
    const b = placeBuilding(world, type, owner, x, y, {built: true, facing});
    if (spec.stock) b.stock = {...spec.stock};
    for (const unit of musterBand(world, spec.garrison ?? {}, owner, x, y)) {
      enterGarrison(world, unit, b);
    }
  }
}

/** A seat's opening: the headquarters with its stock, settlers and
 * ashigaru in front of it, and in a mission whatever else stands. A camp
 * has no headquarters: its band stands where one would. */
function settle(
  world: World,
  owner: number,
  start: StartSpot,
  setup: MissionSetup = {},
  startRice = 1,
): void {
  if (setup.camp) {
    prebuild(world, setup, owner, start);
    musterBand(world, setup, owner, start.x + 1, start.y + 1);
    return;
  }
  const hq = placeBuilding(
    world,
    BuildingTypeId.headquarters,
    owner,
    start.x,
    start.y,
    {built: true},
  );
  hq.stock = {...(setup.stock ?? START_STOCK)};
  const rice = hq.stock[Good.rice];
  if (rice !== undefined && startRice !== 1) {
    hq.stock[Good.rice] = Math.round(rice * startRice);
  }
  prebuild(world, setup, owner, start);
  const door = doorTile({x: start.x, y: start.y, side: 3}, FACE_SOUTH);
  const {settlers = START_SETTLERS, ashigaru = START_ASHIGARU} = setup;
  muster(world, UnitTypeId.settler, owner, door.x, door.y + 2, settlers);
  musterBand(
    world,
    {ashigaru, musketeers: setup.musketeers, samurai: setup.samurai},
    owner,
    door.x,
    door.y + 5,
  );
}

/** The opening a mission gives a seat: the player's, or a rival's. */
function setupOf(
  mission: MissionDef | undefined,
  owner: number,
): MissionSetup | undefined {
  return owner === MISSION_SEAT ? mission?.setup : mission?.rivals?.[owner];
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
  // A mission's ground and opening are authored: no layout, no omens.
  const variety = mapFile
    ? {home: 0, omens: []}
    : resolveVariety(config.seed | 0, config);
  const omens = variety.omens.flatMap(id => omenDef(id) ?? []);
  if (config.mission !== undefined && !mapFile) {
    throw new Error(
      `mission ${config.mission} needs its map: boot through createWorldAsync`,
    );
  }
  if (mapFile) {
    const authored = parseMapData(mapFile);
    // A mission may seat its players at the map's starts in its own order,
    // and more than one at the same start: a camp needs no ground.
    const order = missionDef(config.mission ?? NO_ID)?.starts;
    const seats = order?.length ?? authored.players;
    if (seats !== config.players.length) {
      throw new Error(`the map seats ${seats}, not ${config.players.length}`);
    }
    ({map, starts} = authored);
    if (order) starts = order.map(at => starts[at]!);
  } else {
    ({map, starts} = generateMap(
      rng,
      resolveMapSize(
        config.mapSize ?? MAP_SIZE_BY_SEATS[config.players.length],
      ),
      config.players.length,
      {
        home: homeLayout(variety.home),
        extraIron: omens.reduce((n, o) => n + (o.homeIron ?? 0), 0),
      },
    ));
  }
  const world = emptyWorld(config, map, starts, rng.state);
  getSlice(world, varietySlice).home = variety.home;
  getSlice(world, varietySlice).omens = variety.omens;
  const startRice = omens.reduce((r, o) => r * (o.startRice ?? 1), 1);
  const mission = missionDef(world.missionId);
  starts.forEach((start, owner) =>
    settle(world, owner, start, setupOf(mission, owner), startRice),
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
