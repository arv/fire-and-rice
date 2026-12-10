/**
 * Every order a seat can give, as data. Each payload is described with the
 * schema, so the TypeScript type and the screen for untrusted input (network
 * frames, replay files) come from one place and cannot disagree.
 *
 * The screen checks shape and range only. Whether the order is *allowed* —
 * whose unit, which tier, enough goods — is the handler's job, in the system
 * that claims the command (systems/system.ts).
 */
import {gridFor, MAX_MAP_SIZE} from '../shared/grid.ts';
import {BUILDING_TYPE_IDS} from './defs/buildings.ts';
import {CONSUMER_IDS, MAX_SMITHY_KEEP} from './defs/economy.ts';
import {GOOD_IDS} from './defs/goods.ts';
import {MAX_BUY_TARGET} from './defs/market.ts';
import {QUARRY_MIX_MAX} from './defs/production.ts';
import {UNIT_TYPE_IDS} from './defs/units.ts';
import {UPGRADE_IDS} from './defs/upgrades.ts';
import {ANGLE_STEPS} from './footprint.ts';
import * as Ability from './ids/abilityIdEnum.ts';
import * as Admin from './ids/adminActionEnum.ts';
import * as K from './ids/commandKindEnum.ts';
import * as Policy from './ids/policyIdEnum.ts';
import type {CommandKind} from './ids/types.ts';
import {TRADE_GOODS} from './market.ts';
import {
  bool,
  int,
  list,
  oneOf,
  record,
  type Infer,
  type Type,
  added,
} from './schema.ts';

/** Units one order may name. */
export const MAX_ORDER_UNITS = 1024;
/** Orders accepted from one client frame. */
export const MAX_COMMANDS_PER_BATCH = 64;

const coord = int(0, gridFor(MAX_MAP_SIZE) - 1);
const id = int(0);
const unitIds = list(id, MAX_ORDER_UNITS);
const good = oneOf(GOOD_IDS);
const building = oneOf(BUILDING_TYPE_IDS);

const PAYLOADS = {
  /** Walk there past everything. `queue` (Shift) waits behind the route
   * already being walked instead of replacing it. */
  [K.moveUnits]: record({unitIds, x: coord, y: coord, queue: bool()}),
  /** Walk there and fight what is met. `half` walks the first half of the
   * way past everything, so that a squad can get clear of a fight. */
  [K.attackMove]: record({
    unitIds,
    x: coord,
    y: coord,
    queue: bool(),
    half: bool(),
  }),
  /** Attack a unit or a building. */
  [K.attackTarget]: record({unitIds, targetId: id}),
  /** Walk there and back until told otherwise. `queue` adds a spot to a
   * patrol already walked. */
  [K.patrol]: record({unitIds, x: coord, y: coord, queue: bool()}),
  [K.holdPosition]: record({unitIds}),
  [K.stopUnits]: record({unitIds}),
  /** Spear wall toggles; a volley is aimed at (x, y). */
  [K.useAbility]: record({
    unitIds,
    ability: oneOf([Ability.spearWall, Ability.volley, Ability.charge]),
    x: coord,
    y: coord,
  }),
  [K.garrison]: record({unitIds, buildingId: id}),
  /** Soldiers go to a rival's building, take up the rice there, and bring
   * it home. */
  [K.plunder]: record({unitIds, buildingId: id}),
  /** Order soldiers out, as many as `count`. */
  [K.ungarrison]: record({buildingId: id, count: int(1, 16)}),
  /** Order every soldier out of every building of the seat's. */
  [K.ungarrisonAll]: record({}),
  /** `angle` turns it off the quarters: 256 steps to a turn, with `facing`
   * the side nearest it (footprint.ts). Left out, or -1, it is the facing's
   * quarter turn. */
  [K.build]: record({
    building,
    x: coord,
    y: coord,
    facing: oneOf([0, 1, 2, 3]),
    angle: added(int(-1, ANGLE_STEPS - 1), -1),
  }),
  [K.demolish]: record({buildingId: id}),
  [K.setPaused]: record({buildingId: id, paused: bool()}),
  /** "Supply this site first". */
  [K.setSitePriority]: record({buildingId: id, priority: bool()}),
  [K.upgrade]: record({buildingId: id, upgrade: oneOf(UPGRADE_IDS)}),
  /** Who gets a contested good first: consumers, best first. */
  [K.setDistribution]: record({
    good,
    order: list(oneOf(CONSUMER_IDS), CONSUMER_IDS.length),
  }),
  /** What smithies keep in store, most wanted first. */
  [K.setSmithyPriorities]: record({
    targets: list(
      record({good, keep: int(0, MAX_SMITHY_KEEP)}),
      GOOD_IDS.length,
    ),
  }),
  /** Turn a settler into a soldier at the HQ or a castle. */
  [K.assembleSoldier]: record({buildingId: id, unit: oneOf(UNIT_TYPE_IDS)}),
  /** Take back the last such order that nobody has been armed for. */
  [K.cancelSoldier]: record({buildingId: id, unit: oneOf(UNIT_TYPE_IDS)}),
  /** "Keep garrisons full", for the headquarters or a castle. */
  [K.setKeepGarrisons]: record({buildingId: id, on: bool()}),
  /** The goods a market sells. */
  [K.setMarketSales]: record({
    buildingId: id,
    goods: list(good, GOOD_IDS.length),
  }),
  /** The goods a market buys for coin, each until the seat's stores hold
   * `target` of it. */
  [K.setMarketBuys]: record({
    buildingId: id,
    orders: list(
      record({good: oneOf(TRADE_GOODS), target: int(1, MAX_BUY_TARGET)}),
      TRADE_GOODS.length,
    ),
  }),
  /** Centre a building's work area on a tile; its own tile takes the area
   * back home. */
  [K.setWorkArea]: record({buildingId: id, x: coord, y: coord}),
  /** How a quarry shares its trips between rock and sulfur vent, as whole
   * numbers: 1 and 3 is one trip to the rock for three to the vent. */
  [K.setQuarryMix]: record({
    buildingId: id,
    stone: int(0, QUARRY_MIX_MAX),
    sulfur: int(0, QUARRY_MIX_MAX),
  }),
  [K.choosePolicy]: record({
    policy: oneOf([
      Policy.guilds,
      Policy.freeMarkets,
      Policy.warriorFarmers,
      Policy.warriorClass,
    ]),
  }),
  [K.answerSubmission]: record({from: int(0, 3), accept: bool()}),
  [K.surrender]: record({}),
  /** `arg` and `count` mean what the action says: a good and how many, or a
   * unit type and how many, at tile (x, y). */
  [K.admin]: record({
    action: oneOf([
      Admin.toggleInstantBuild,
      Admin.grantGoods,
      Admin.spawnUnit,
    ]),
    arg: int(0),
    count: int(0, 10_000),
    x: coord,
    y: coord,
  }),
} satisfies Record<CommandKind, Type<unknown>>;

type Payloads = typeof PAYLOADS;

/** The fields a command may be written without. */
type MayLeaveOut = 'angle';

type Written<T> = Omit<T, MayLeaveOut> &
  Partial<Pick<T, keyof T & MayLeaveOut>>;

export type SimCommand = {
  [K in keyof Payloads]: {kind: K} & Written<Infer<Payloads[K]>>;
}[keyof Payloads];

export type CommandOf<K extends CommandKind> = Extract<SimCommand, {kind: K}>;

/** A clean copy of a well-formed command, or null. Unknown properties are
 * dropped, so nothing unchecked reaches the sim or a replay. */
export function sanitizeCommand(raw: unknown): SimCommand | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const kind = (raw as {kind?: unknown}).kind;
  if (typeof kind !== 'number' || !Object.hasOwn(PAYLOADS, kind)) return null;
  try {
    const payload = PAYLOADS[kind as CommandKind].decode(raw) as {
      angle?: number;
    };
    // An order that left the angle out goes on without one.
    if (payload.angle === -1) delete payload.angle;
    return {kind, ...payload} as SimCommand;
  } catch {
    return null;
  }
}

/** The screen for one client frame's list of orders. */
export function sanitizeCommands(
  raw: unknown,
  limit: number = MAX_COMMANDS_PER_BATCH,
): SimCommand[] {
  if (!Array.isArray(raw)) return [];
  const out: SimCommand[] = [];
  for (const entry of raw.slice(0, limit)) {
    const cmd = sanitizeCommand(entry);
    if (cmd) out.push(cmd);
  }
  return out;
}
