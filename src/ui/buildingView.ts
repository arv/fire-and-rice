/**
 * What the building panel says about a building, worked out from its
 * snapshot and its def: the panel only draws this (hand-off section 13).
 */
import type {BuildingSnap} from '../protocol/messages';
import {auraOn, inReach, type AuraBonus, type AuraSource} from '../sim/auras';
import {buildingDef, type RecipeDef} from '../sim/defs/buildings';
import {FOOD_GOODS} from '../sim/defs/economy';
import {
  goodDef,
  goodEntries,
  NO_GOOD,
  type GoodAmounts,
} from '../sim/defs/goods';
import {professionDef} from '../sim/defs/professions';
import {UPGRADE_DEFS, upgradeDef, type UpgradeDef} from '../sim/defs/upgrades';
import {growthProblem, type PlacementView} from '../sim/footprint';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import type {BuildingStatus, GoodId, PolicyId} from '../sim/ids/types';
import {salePrice, SELLABLE_GOODS} from '../sim/market';
import {PLACEMENT_WORDS, upgradeLock, type Standing} from './buildLock';

export interface InputLine {
  /** A good, or 0 for "any food". */
  good: GoodId | 0;
  have: number;
  /** What one cycle takes. */
  need: number;
  missing: boolean;
}

export interface WorkerLine {
  name: string;
  /** The tool the trade needs, or 0. */
  tool: GoodId | 0;
  count: number;
  staffed: boolean;
  /** Nobody in HQ stock to hand over: the smithy is asked for one. */
  toolMissing: boolean;
}

export interface StatusLine {
  text: string;
  /** The good it waits for, for its icon, or 0. */
  good: GoodId | 0;
  tone: 'good' | 'warn' | 'idle';
}

const STATUS_WORDS: Readonly<Record<BuildingStatus, string>> = {
  [Status.ok]: 'Working',
  [Status.noWorker]: 'No worker',
  [Status.noTool]: 'No tool',
  [Status.noMaterials]: 'Waiting for materials',
  [Status.noInput]: 'Waiting for input',
  [Status.noFood]: 'Waiting for food',
  [Status.outputFull]: 'Goods are not being collected',
  [Status.noResource]: 'Nothing left to gather',
  [Status.unreachable]: 'Carriers cannot reach it',
  [Status.paused]: 'Paused',
};

/** The recipe in hand, or the one it would start with. */
function recipeOf(b: BuildingSnap): RecipeDef | undefined {
  const {recipes} = buildingDef(b.type);
  return recipes[b.recipe] ?? recipes[0];
}

/** Where the general words would mislead. */
function ownWords(b: BuildingSnap, status: BuildingStatus): string | null {
  if (b.state !== BuildingState.built) return null;
  if (b.type === BuildingTypeId.forester && status === Status.noResource) {
    return 'Nowhere to plant';
  }
  if (b.type === BuildingTypeId.market && status === Status.noInput) {
    return b.sales.length === 0 ? 'Choose what to sell' : 'Nothing to sell yet';
  }
  return null;
}

export function statusLine(b: BuildingSnap): StatusLine {
  const status = b.paused ? Status.paused : b.status;
  const waits =
    status === Status.noMaterials ||
    status === Status.noInput ||
    status === Status.noTool;
  const good = waits && b.missing !== NO_GOOD ? b.missing : 0;
  const named = good ? `: ${goodDef(good).name.toLowerCase()}` : '';
  return {
    text: ownWords(b, status) ?? STATUS_WORDS[status] + named,
    good,
    tone:
      status === Status.ok
        ? 'good'
        : status === Status.paused
          ? 'idle'
          : 'warn',
  };
}

export function workerLine(b: BuildingSnap): WorkerLine | null {
  const def = buildingDef(b.type);
  if (def.workers === 0 || b.state !== BuildingState.built) return null;
  const trade = professionDef(def.worker);
  return {
    name: trade.name,
    tool: trade.tool === NO_GOOD ? 0 : trade.tool,
    count: def.workers,
    staffed: b.staffed,
    toolMissing: b.status === Status.noTool,
  };
}

/** The goods a cycle takes, and for heavy work the food on hand. */
export function inputLines(b: BuildingSnap): InputLine[] {
  const def = buildingDef(b.type);
  if (b.state !== BuildingState.built) return [];
  const lines: InputLine[] = goodEntries(recipeOf(b)?.inputs ?? {}).map(
    ([good, need]) => {
      const have = b.inputs[good] ?? 0;
      return {good, need, have, missing: have < need};
    },
  );
  if (def.workers > 0 && professionDef(def.worker).heavy) {
    const have = FOOD_GOODS.reduce((n, g) => n + (b.inputs[g] ?? 0), 0);
    lines.push({
      good: 0,
      need: 1,
      have,
      missing: b.status === Status.noFood || have === 0,
    });
  }
  return lines;
}

/** Materials a site or an upgrade still waits for. */
export function stillNeeded(b: BuildingSnap): [GoodId, number][] {
  return goodEntries(b.needs).filter(([, n]) => n > 0);
}

export interface UpgradeOffer {
  def: UpgradeDef;
  /** Why it is not open yet, or null. */
  lock: string | null;
}

/** Why this building cannot take an upgrade it is otherwise open to. */
function groundLock(
  b: BuildingSnap,
  upgrade: UpgradeDef,
  ground: PlacementView,
): string | null {
  if (upgrade.oncePerPlayer) {
    for (const other of ground.buildings as Iterable<BuildingSnap>) {
      if (
        other.owner === b.owner &&
        (other.upgrade === upgrade.id || other.upgrades.includes(upgrade.id))
      ) {
        return 'Only once a game, and you have it';
      }
    }
  }
  if (upgrade.becomes === undefined) return null;
  const problem = growthProblem(ground, b, upgrade.becomes);
  return problem === null
    ? null
    : `No room to grow. ${PLACEMENT_WORDS[problem]}`;
}

/**
 * The upgrades on offer: none while a site, or while one is going in, and
 * not those it has. With the ground at hand, one that would not fit, or that
 * is already had, says so.
 */
export function upgradeOffers(
  b: BuildingSnap,
  standing: Standing,
  ground?: PlacementView,
): UpgradeOffer[] {
  if (b.state !== BuildingState.built || b.upgrade !== 0) return [];
  return UPGRADE_DEFS.filter(
    u => u.on === b.type && !b.upgrades.includes(u.id),
  ).map(def => ({
    def,
    lock:
      upgradeLock(def, standing) ??
      (ground ? groundLock(b, def, ground) : null),
  }));
}

/** The names of what has been installed. */
export function installedNames(b: BuildingSnap): string[] {
  return b.upgrades.map(id => upgradeDef(id).name);
}

/** Whether it makes things in cycles from recipes, which is what leaves
 * goods at its door. */
export function produces(b: BuildingSnap): boolean {
  return (
    b.state === BuildingState.built &&
    (buildingDef(b.type).recipes.length > 0 || b.type === BuildingTypeId.market)
  );
}

/** Whether it works in cycles, which is what has a progress bar and a
 * productivity figure. */
export function hasCycle(b: BuildingSnap): boolean {
  return (
    produces(b) ||
    (b.state === BuildingState.built &&
      (b.type === BuildingTypeId.forester ||
        b.type === BuildingTypeId.scribeHouse))
  );
}

/** Whether a shrine or temple is at work, as the sim judges it. */
function isAtWork(b: BuildingSnap): boolean {
  return (
    b.state === BuildingState.built &&
    !b.paused &&
    b.staffed &&
    buildingDef(b.type).speedAura > 0
  );
}

/** What a shrine or temple nearby gives this building. */
export function auraBonus(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
  economyPolicy: PolicyId | 0,
): AuraBonus {
  const sources: AuraSource[] = [];
  for (const other of buildings) if (isAtWork(other)) sources.push(other);
  return auraOn(b, sources, economyPolicy);
}

export interface ReachLine {
  /** Its owner's finished buildings in reach that it concerns. */
  count: number;
  /** Of those, how many are done (surveyed paddies). */
  done: number;
}

function reachOf(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
  concerns: (other: BuildingSnap) => boolean,
): BuildingSnap[] {
  return [...buildings].filter(
    other =>
      other.id !== b.id &&
      other.owner === b.owner &&
      other.state === BuildingState.built &&
      concerns(other) &&
      inReach(b, other),
  );
}

/** The workplaces a shrine or temple reaches. */
export function auraReach(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
): number {
  return reachOf(b, buildings, hasCycle).length;
}

/** The paddies a scribe reaches, and how many it has surveyed. */
export function paddyReach(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
): ReachLine {
  const paddies = reachOf(
    b,
    buildings,
    other => other.type === BuildingTypeId.ricePaddy,
  );
  return {count: paddies.length, done: paddies.filter(p => p.surveyed).length};
}

export interface SaleLine {
  good: GoodId;
  /** Coin the next sale fetches. */
  price: number;
}

/** What a market can sell, at what the seat would get for it now. */
export function saleLines(
  priceCut: GoodAmounts,
  economyPolicy: PolicyId | 0,
): SaleLine[] {
  return SELLABLE_GOODS.map(good => ({
    good,
    price: salePrice(good, priceCut, economyPolicy),
  }));
}
