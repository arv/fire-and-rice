/**
 * The World: everything the match is. This file declares the core state —
 * its shape is the save, the clone and the hash (worldType.ts) — and the
 * few operations every system shares.
 *
 * Two places hold state, and there is no third:
 *  - the core records below, which are what a seat can observe: the
 *    protocol snapshots them and the renderer and UI draw them;
 *  - a system's slices (systems/system.ts), for its private bookkeeping —
 *    jobs, reservations, timers. Declared in the system's own file, so a
 *    task adds state without editing this one.
 *
 * A module-level variable that outlives a tick is a bug: it is not saved.
 */
import {tileIdx, inBounds} from '../shared/grid.ts';
import {BUILDING_TYPE_IDS, buildingDef} from './defs/buildings.ts';
import {DIFFICULTY_IDS} from './defs/difficulty.ts';
import {GOOD_IDS, NO_GOOD} from './defs/goods.ts';
import {PROFESSION_IDS} from './defs/professions.ts';
import {UNIT_TYPE_IDS, unitDef} from './defs/units.ts';
import {UPGRADE_IDS} from './defs/upgrades.ts';
import type {GameEvent} from './events.ts';
import {
  ANGLE_STEPS,
  doorTile,
  footprintCentre,
  footprintOf,
  forEachFootprintTile,
  givesWayToBuilding,
  resolveAngle,
  type Facing,
} from './footprint.ts';
import * as State from './ids/buildingStateEnum.ts';
import * as Status from './ids/buildingStatusEnum.ts';
import * as Crop from './ids/cropStageEnum.ts';
import * as Event from './ids/eventKindEnum.ts';
import * as Match from './ids/matchStateEnum.ts';
import * as Node from './ids/nodeIdEnum.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import * as Policy from './ids/policyIdEnum.ts';
import * as Profession from './ids/professionIdEnum.ts';
import * as Tier from './ids/tierIdEnum.ts';
import {NO_ID} from './ids/types.ts';
import type {
  BuildingTypeId,
  EntityId,
  GoodId,
  Owner,
  UnitTypeId,
} from './ids/types.ts';
import * as Action from './ids/unitActionEnum.ts';
import * as Order from './ids/unitOrderEnum.ts';
import {
  MAP_TYPE,
  MIRRORED_GRIDS,
  recomputeTileBlocked,
  type GameMap,
  type MirroredGrid,
} from './map.ts';
import {
  added,
  bool,
  counts,
  dict,
  int,
  list,
  num,
  oneOf,
  record,
  SchemaError,
  type Infer,
} from './schema.ts';

const goodOrNone = oneOf<GoodId | typeof NO_GOOD>([NO_GOOD, ...GOOD_IDS]);
const goods = counts<GoodId>();

export const UNIT = record({
  id: int(),
  kind: oneOf(UNIT_TYPE_IDS),
  owner: int(),
  x: num(),
  y: num(),
  hp: num(),
  maxHp: num(),
  /** A worker's trade; `none` otherwise. */
  profession: oneOf(PROFESSION_IDS),
  /** What it is visibly doing. */
  action: oneOf([
    Action.idle,
    Action.walk,
    Action.work,
    Action.fight,
    Action.dead,
  ]),
  /** The player's standing order. */
  order: oneOf([
    Order.none,
    Order.move,
    Order.attack,
    Order.attackMove,
    Order.hold,
    Order.patrol,
  ]),
  /** Tiles still to walk, as indices; `pathIdx` is the next one. */
  path: list(int(0)),
  pathIdx: int(0),
  /** What it is attacking, or -1. */
  targetId: int(),
  /** The point it turns to while working or fighting. */
  lookX: num(),
  lookY: num(),
  /** Its workplace or garrison, or -1. */
  homeId: int(),
  /** Inside `homeId`: not on the map, not drawn. */
  inside: bool(),
  /** In its hands or on its back: NO_GOOD and 0 when empty. A carrier's
   * job is for these (logisticsJobs.ts). */
  carryGood: goodOrNone,
  carryCount: int(0),
  /** A second good a carrier has with it, of another errand on the same
   * walk: what the other leg of its trip is bringing, once it has it. */
  secondGood: goodOrNone,
  secondCount: int(0),
  /** Veterancy. */
  rank: int(0),
  /** Gunpowder a musketeer carries. */
  ammo: int(0),
  /** Its ability is running: a spear wall is set, or a charge is on. */
  abilityOn: bool(),
  /** Ticks until its ability can be used again; 0 = ready. */
  abilityCooldown: int(0),
  /** The tick it died, or -1 while alive. The body lingers CORPSE_TICKS. */
  deadTick: int(),
});
export type Unit = Infer<typeof UNIT>;

const BUILDING_FIELDS = record({
  id: int(),
  type: oneOf(BUILDING_TYPE_IDS),
  owner: int(),
  /** Top-left tile; the side comes from the def (footprint.ts). */
  x: int(),
  y: int(),
  facing: oneOf<Facing>([0, 1, 2, 3]),
  /** The way its door looks, in 256 steps to a turn; `facing` is the side
   * nearest it (footprint.ts). */
  angle: added(int(-1, ANGLE_STEPS - 1), -1),
  state: oneOf([State.site, State.built]),
  hp: num(),
  maxHp: num(),
  paused: bool(),
  /** The player's "supply this site first". */
  priority: bool(),
  /** The tile its work area is centred on, where the owner has moved it away
   * from the building, else -1 (sim/workArea.ts). */
  workX: added(int(-1), -1),
  workY: added(int(-1), -1),
  /** A quarry's shares of its trips, rock and sulfur vent (sim/systems/
   * quarryMix.ts), and the trips of each it has set out on since they were
   * last set. */
  mixStone: added(int(0), 1),
  mixSulfur: added(int(0), 1),
  tripsStone: added(int(0), 0),
  tripsSulfur: added(int(0), 0),
  /** The upgrade being installed, or 0. */
  upgrade: oneOf([0, ...UPGRADE_IDS]),
  /** The upgrades installed that did not make it another type, in order. */
  upgrades: list(oneOf(UPGRADE_IDS), UPGRADE_IDS.length),
  /** A paddy the scribe has surveyed. */
  surveyed: bool(),
  /** What a market sells. */
  sales: list(oneOf(GOOD_IDS), GOOD_IDS.length),
  /** Materials a site or an upgrade still waits for. */
  needs: goods,
  /** Materials that have gone into it, building and upgrades together: what
   * demolishing it gives a share of back. */
  spent: goods,
  /** Ticks of construction or of installing an upgrade done once the materials are in, out of
   * `buildTotal` (0 until the construction system sets it). */
  buildTicks: int(0),
  buildTotal: int(0),
  /** Delivered inputs and food waiting to be used. */
  inputs: goods,
  /** Finished goods waiting outside the door: the visible stack. */
  outputs: goods,
  /** Goods held in store (HQ, granary). */
  stock: goods,
  /** Goods at a harbour waiting for a boat to take them on
   * (systems/shipping.ts). */
  quay: goods,
  /** The recipe in hand as an index into the def's, or -1. */
  recipe: int(-1),
  /** Ticks done of the cycle in hand, out of `cycleTicks` (0 = none). */
  progress: int(0),
  cycleTicks: int(0),
  /** Share of the last PRODUCTIVITY_WINDOW_TICKS spent working, 0..1. */
  productivity: num(),
  /** The resident worker, or -1. */
  workerId: int(),
  /** Why it is or is not working, for the idle icon and the panel. */
  status: oneOf([
    Status.ok,
    Status.noWorker,
    Status.noTool,
    Status.noMaterials,
    Status.noInput,
    Status.noFood,
    Status.outputFull,
    Status.noResource,
    Status.unreachable,
    Status.paused,
  ]),
  /** The good `status` is waiting for, or NO_GOOD. */
  missing: goodOrNone,
  /** Soldiers ordered here and not yet armed, first ordered first (the
   * headquarters and castles). */
  training: list(oneOf(UNIT_TYPE_IDS)),
  /** "Keep garrisons full": arm soldiers here, unasked, while any garrison
   * has room. */
  keepGarrisons: bool(),
  /** A paddy's field, and the loads of rice in it (each comes with a load
   * of straw): what this year's harvest will give while it grows, and what
   * is left to reap once it is ripe. */
  crop: oneOf([Crop.fallow, Crop.growing, Crop.ripe]),
  cropLoads: int(0),
  /** The tick the oldest food waiting outside spoils, or -1. */
  spoilTick: int(-1),
  /** Destroyed this tick; removed at its end. */
  dead: bool(),
});
/** A building as saved. One saved without an angle stands at its facing's
 * quarter turn, and the two must agree. */
export const BUILDING: typeof BUILDING_FIELDS = {
  ...BUILDING_FIELDS,
  decode(raw) {
    const b = BUILDING_FIELDS.decode(raw);
    const angle = resolveAngle(b.type, b.facing, b.angle);
    if (angle === null) {
      throw new SchemaError(`angle ${b.angle} is not facing ${b.facing}`);
    }
    b.angle = angle;
    return b;
  },
};
export type Building = Infer<typeof BUILDING>;

export const PLAYER = record({
  id: int(),
  kind: oneOf([PlayerKind.human, PlayerKind.ai]),
  alive: bool(),
  /** Highest tier ever unlocked. */
  tier: oneOf([Tier.village, Tier.domain, Tier.province]),
  /** A computer seat's strength, or 0. */
  difficulty: oneOf([0, ...DIFFICULTY_IDS]),
  /** Guilds or free markets, 0 until chosen. */
  economyPolicy: oneOf([0, Policy.guilds, Policy.freeMarkets]),
  /** Warrior-farmers or a warrior class, 0 until chosen. */
  warriorPolicy: oneOf([0, Policy.warriorFarmers, Policy.warriorClass]),
  prestige: num(),
  /** What the smithies keep in store, most wanted first. */
  smithy: list(record({good: oneOf(GOOD_IDS), keep: int(0)})),
  /** The share (0..1) that repeated sales have knocked off each good's
   * market price; no entry = full price. */
  priceCut: goods,
  /** The seat this one is a vassal of, or -1. A vassal fights only to
   * defend its town, sends its lord a share of its rice and counts as
   * defeated for victory (systems/submission.ts). */
  lord: int(),
  /** The tick it was eliminated, or -1 while it is in the match. */
  fallenTick: int(),
  /** It left of its own accord (the `surrender` command). */
  surrendered: bool(),
  /** The computer seats whose offer of submission waits for this seat's
   * answer. */
  offers: list(int(0)),
});
export type PlayerState = Infer<typeof PLAYER>;

/** The core state, in the order it is saved and hashed. */
export const WORLD_CORE = record({
  tick: int(0),
  /** The shared RNG's state (shared/rng.ts). */
  rngState: int(),
  /** The next entity id, shared by units and buildings. */
  nextId: int(1),
  map: MAP_TYPE,
  units: dict(UNIT),
  buildings: dict(BUILDING),
  players: list(PLAYER),
  /** Each seat's headquarters spot. */
  starts: list(record({x: int(), y: int()})),
  /** How the match is decided and where that stands. */
  outcome: record({
    state: oneOf([Match.playing, Match.over]),
    /** The winning seat, or -1. */
    winner: int(),
    /** The match setting: prestige cannot win (it is still counted). */
    conquestOnly: bool(),
    /** The seat whose prestige countdown is running, or -1. It stays set
     * when that countdown is what won (wonByPrestige). */
    countdownBy: int(),
    /** The tick the countdown ends, or -1. */
    countdownEnd: int(),
    /** The match setting: the tick at which the prestige leader wins, or
     * -1 for none. */
    deadline: added(int(-1), -1),
    /** The deadline is what decided the match. */
    byDeadline: added(bool(), false),
  }),
  /** Sandbox switches; `enabled` is false in networked matches. */
  admin: record({enabled: bool(), instantBuild: bool()}),
  /** The campaign mission this world was built from, or -1... */
  missionId: int(),
  /** ...and which of its objectives are met. */
  objectivesDone: list(bool()),
});

/** One changed tile, for mirrors of the map: its value in every mirrored
 * grid. */
export type MapDelta = {idx: number} & Record<MirroredGrid, number>;

export type World = Infer<typeof WORLD_CORE> & {
  /** Systems' private state by slice name (systems/system.ts). */
  slices: Map<string, unknown>;
  /** Outboxes, drained once per publish; not saved or hashed. */
  pendingDeltas: MapDelta[];
  pendingEvents: GameEvent[];
  /**
   * What can be worked out again from the state above: travel-time fields,
   * indexes. Not saved, cloned or hashed — a loaded or cloned world starts
   * with it empty (derived() below).
   */
  cache: Map<string, unknown>;
  /** Counts tile changes since this world was made or loaded, so a cache
   * can tell it is stale. Never copy it into a slice. */
  mapRevision: number;
};

/**
 * A per-world cache entry, built on first use. The rule that keeps worlds in
 * step: what you read from it must be exactly what a fresh build from the
 * saved state would give, every tick. A cache that remembers anything a
 * rebuild would not is hidden state, and a loaded world then ticks
 * differently. To refresh after the map changes, store `mapRevision` inside
 * the entry and compare.
 */
export function derived<T>(world: World, key: string, build: () => T): T {
  let value = world.cache.get(key) as T | undefined;
  if (value === undefined) {
    value = build();
    world.cache.set(key, value);
  }
  return value;
}

/** How long a body stays on the ground. */
export const CORPSE_TICKS = 100;

export function tileDelta(map: GameMap, idx: number): MapDelta {
  const delta = {idx} as MapDelta;
  for (const grid of MIRRORED_GRIDS) delta[grid] = map[grid][idx]!;
  return delta;
}

/** Call after changing anything about a tile: recomputes `blocked` and
 * tells the mirrors. */
export function tileChanged(world: World, idx: number): void {
  recomputeTileBlocked(world.map, idx);
  world.mapRevision++;
  world.pendingDeltas.push(tileDelta(world.map, idx));
}

export function emit(world: World, event: GameEvent): void {
  world.pendingEvents.push(event);
}

/** How many of `good` a unit has in its hands or on its back. */
export function carrying(u: Unit, good: GoodId): number {
  return (
    (u.carryGood === good ? u.carryCount : 0) +
    (u.secondGood === good ? u.secondCount : 0)
  );
}

/** What a unit has with it, a good and how many at a time. */
export function* loadOf(u: Unit): Generator<[GoodId, number]> {
  if (u.carryGood !== NO_GOOD) yield [u.carryGood, u.carryCount];
  if (u.secondGood !== NO_GOOD) yield [u.secondGood, u.secondCount];
}

/** Whether a unit has anything with it. */
export function isLaden(u: Unit): boolean {
  return u.carryGood !== NO_GOOD || u.secondGood !== NO_GOOD;
}

export function isDead(u: Unit): boolean {
  return u.deadTick >= 0;
}

export function spawnUnit(
  world: World,
  kind: UnitTypeId,
  owner: Owner,
  x: number,
  y: number,
): Unit {
  const def = unitDef(kind);
  const unit: Unit = {
    id: world.nextId++,
    kind,
    owner,
    x,
    y,
    hp: def.hp,
    maxHp: def.hp,
    profession: Profession.none,
    action: Action.idle,
    order: Order.none,
    path: [],
    pathIdx: 0,
    targetId: NO_ID,
    lookX: x,
    lookY: y,
    homeId: NO_ID,
    inside: false,
    carryGood: NO_GOOD,
    carryCount: 0,
    secondGood: NO_GOOD,
    secondCount: 0,
    rank: 0,
    ammo: 0,
    abilityOn: false,
    abilityCooldown: 0,
    deadTick: NO_ID,
  };
  world.units.set(unit.id, unit);
  return unit;
}

export function killUnit(world: World, unit: Unit): void {
  if (isDead(unit)) return;
  unit.deadTick = world.tick;
  unit.hp = 0;
  unit.action = Action.dead;
  unit.order = Order.none;
  unit.path = [];
  unit.pathIdx = 0;
}

/**
 * Put a building on the map and claim its tiles. The caller has checked
 * placementProblem(). Units caught under the walls are moved to the door.
 */
export function placeBuilding(
  world: World,
  type: BuildingTypeId,
  owner: Owner,
  x: number,
  y: number,
  options: {built?: boolean; facing?: Facing; angle?: number} = {},
): Building {
  const def = buildingDef(type);
  const {built = false, facing = 0} = options;
  const angle = resolveAngle(type, facing, options.angle);
  if (angle === null) {
    throw new Error(`angle ${options.angle} is not facing ${facing}`);
  }
  const building: Building = {
    id: world.nextId++,
    type,
    owner,
    x,
    y,
    facing,
    angle,
    state: built ? State.built : State.site,
    hp: def.hp,
    maxHp: def.hp,
    paused: false,
    priority: false,
    workX: -1,
    workY: -1,
    mixStone: 1,
    mixSulfur: 1,
    tripsStone: 0,
    tripsSulfur: 0,
    upgrade: 0,
    upgrades: [],
    surveyed: false,
    sales: [],
    needs: built ? {} : {...def.cost},
    // One that a mission starts with is worth as much as one built.
    spent: built ? {...def.cost} : {},
    buildTicks: 0,
    buildTotal: 0,
    inputs: {},
    outputs: {},
    stock: {},
    quay: {},
    recipe: -1,
    progress: 0,
    cycleTicks: 0,
    productivity: 0,
    workerId: NO_ID,
    status: Status.ok,
    missing: NO_GOOD,
    training: [],
    keepGarrisons: false,
    crop: Crop.fallow,
    cropLoads: 0,
    spoilTick: -1,
    dead: false,
  };
  world.buildings.set(building.id, building);
  const f = footprintOf(building);
  forEachFootprintTile(f, (tx, ty) => {
    const idx = tileIdx(tx, ty, world.map.size);
    world.map.buildingAt[idx] = building.id;
    // A sapling or a tree out of the woods is cleared for it
    // (placementProblem lets one stand there).
    const node = world.map.node[idx]!;
    if (
      node !== Node.none &&
      givesWayToBuilding(node, world.map.terrain[idx]!)
    ) {
      world.map.node[idx] = Node.none;
      world.map.nodeAmt[idx] = 0;
    }
    tileChanged(world, idx);
  });
  const door = doorTile(f, facing);
  for (const unit of world.units.values()) {
    const tx = Math.floor(unit.x);
    const ty = Math.floor(unit.y);
    if (
      inBounds(tx, ty, world.map.size) &&
      world.map.buildingAt[tileIdx(tx, ty, world.map.size)] === building.id
    ) {
      unit.x = door.x + 0.5;
      unit.y = door.y + 0.5;
      unit.path = [];
      unit.pathIdx = 0;
    }
  }
  return building;
}

/** Free a building's ground now; the record goes at the end of the tick, so
 * systems can still settle what pointed at it (buildingRemoved).
 * `demolished` says its owner pulled it down, which is no bad news. */
export function destroyBuilding(
  world: World,
  building: Building,
  demolished = false,
): void {
  if (building.dead) return;
  building.dead = true;
  forEachFootprintTile(footprintOf(building), (tx, ty) => {
    const idx = tileIdx(tx, ty, world.map.size);
    world.map.buildingAt[idx] = NO_ID;
    tileChanged(world, idx);
  });
  const c = footprintCentre(footprintOf(building));
  emit(world, {
    kind: Event.buildingDestroyed,
    playerId: building.owner,
    building: building.type,
    demolished,
    x: c.x,
    y: c.y,
  });
}

export function findBuilding(world: World, id: EntityId): Building | undefined {
  const b = world.buildings.get(id);
  return b && !b.dead ? b : undefined;
}

/** The unit with this id, if it is alive and `owner`'s: the check every
 * unit order makes. */
export function ownUnit(
  world: World,
  owner: Owner,
  id: EntityId,
): Unit | undefined {
  const u = world.units.get(id);
  return u && u.owner === owner && !isDead(u) ? u : undefined;
}

export function ownBuilding(
  world: World,
  owner: Owner,
  id: EntityId,
): Building | undefined {
  const b = findBuilding(world, id);
  return b && b.owner === owner ? b : undefined;
}

/**
 * Up to `count` walkable tiles, nearest first in rings around (x, y): where
 * to stand a group so that it does not pile onto one tile.
 */
export function walkableTilesNear(
  map: GameMap,
  x: number,
  y: number,
  count: number,
  maxRadius = 24,
): number[] {
  const out: number[] = [];
  for (let r = 0; r <= maxRadius && out.length < count; r++) {
    for (let dy = -r; dy <= r && out.length < count; dy++) {
      for (let dx = -r; dx <= r && out.length < count; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = x + dx;
        const ty = y + dy;
        if (!inBounds(tx, ty, map.size)) continue;
        const idx = tileIdx(tx, ty, map.size);
        if (!map.blocked[idx]) out.push(idx);
      }
    }
  }
  return out;
}
