import type {BuildingSnap} from '../protocol/messages';
import {auraOn, inReach, type AuraBonus, type AuraSource} from '../sim/auras';
import {mayBeHonoured, nearestTo} from '../sim/ceremonies';
import {buildingDef, type RecipeDef} from '../sim/defs/buildings';
import {FOOD_GOODS} from '../sim/defs/economy';
import {
  goodDef,
  goodEntries,
  NO_GOOD,
  type GoodAmounts,
} from '../sim/defs/goods';
import {SALTPETRE_PRICE} from '../sim/defs/market';
import {professionDef} from '../sim/defs/professions';
import {unitDef} from '../sim/defs/units';
import {UPGRADE_DEFS, upgradeDef, type UpgradeDef} from '../sim/defs/upgrades';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as ForgeReason from '../sim/ids/forgeReasonEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import type {
  BuildingStatus,
  BuildingTypeId as BuildingType,
  GoodId as Good,
  PolicyId,
  UnitTypeId as UnitType,
} from '../sim/ids/types';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {salePrice, SELLABLE_GOODS} from '../sim/market';
/**
 * What the building panel says about a building, worked out from its
 * snapshot and its def: the panel only draws this (hand-off section 13).
 */
import {farmerBonus, townSaleBonus} from '../sim/policies';
import {upgradeLock, type Standing, inMatch} from './buildLock';
import {isAtWork, reachOf} from './reachView';

export interface InputLine {
  /** A good, or 0 for "any food". */
  good: Good | 0;
  have: number;
  /** What one cycle takes. */
  need: number;
  missing: boolean;
}

export interface WorkerLine {
  name: string;
  /** The tool the trade needs, or 0. */
  tool: Good | 0;
  count: number;
  staffed: boolean;
  /** Nobody in HQ stock to hand over: the smithy is asked for one. */
  toolMissing: boolean;
}

export interface StatusLine {
  text: string;
  /** The good it waits for, for its icon, or 0. */
  good: Good | 0;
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

/** The recipe in hand, or the one it would start with: for a smithy, the
 * one it has chosen. */
function recipeOf(b: BuildingSnap): RecipeDef | undefined {
  const {recipes} = buildingDef(b.type);
  return recipes[b.forge.recipe] ?? recipes[b.recipe] ?? recipes[0];
}

/** Where the general words would mislead. */
function ownWords(b: BuildingSnap, status: BuildingStatus): string | null {
  if (b.state !== BuildingState.built) return null;
  if (b.type === BuildingTypeId.harbour && status === Status.ok) {
    return b.progress01 > 0 ? 'Buying saltpetre' : 'No saltpetre wanted';
  }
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
  // A smithy with all it is to keep in store is well, and not working.
  const resting =
    b.type === BuildingTypeId.smithy &&
    b.state === BuildingState.built &&
    status === Status.ok &&
    b.progress01 === 0 &&
    b.forge.recipe < 0;
  return {
    text: resting
      ? 'Nothing to forge'
      : (ownWords(b, status) ?? STATUS_WORDS[status] + named),
    good,
    tone:
      status === Status.ok
        ? 'good'
        : status === Status.paused
          ? 'idle'
          : 'warn',
  };
}

export interface ForgeView {
  /** The good in hand or next, for its icon, or 0. */
  good: Good | 0;
  /** "Forging: shovel", "Next: shovel" or "Resting". */
  head: string;
  /** How far the good in hand has come, 0..1; 0 when none is. */
  progress: number;
  inHand: boolean;
  /** What it waits for before it can start, or why it rests. */
  wait: string;
  /** Whom the good is for. */
  why: string;
}

function article(name: string): string {
  return /^[aeiou]/i.test(name) ? `an ${name}` : `a ${name}`;
}

/** Whom a smithy's good is for, as the sim worked it out (smithing.ts). */
function forgeWhy(plan: BuildingSnap['forge']): string {
  switch (plan.why) {
    case ForgeReason.post:
      return `For ${article(buildingDef(plan.whom as BuildingType).name.toLowerCase())}, which stands empty without one.`;
    case ForgeReason.site:
      return `For a builder: ${article(buildingDef(plan.whom as BuildingType).name.toLowerCase())} site waits for one.`;
    case ForgeReason.soldier:
      return `For ${article(unitDef(plan.whom as UnitType).name.toLowerCase())} in training.`;
    case ForgeReason.list:
      return 'Your list wants more of it in store.';
    default:
      return plan.inHand
        ? 'Nobody waits for it now. It is finished all the same.'
        : '';
  }
}

/** What stops a smithy starting the good it has chosen. */
function forgeWait(b: BuildingSnap): string {
  const status = b.paused ? Status.paused : b.status;
  switch (status) {
    case Status.ok:
      return 'About to start.';
    case Status.noInput:
      return b.missing !== NO_GOOD
        ? `Waiting for ${goodDef(b.missing).name.toLowerCase()}.`
        : 'Waiting for input.';
    case Status.noFood:
      return 'Waiting for food.';
    case Status.outputFull:
      return 'Waiting for carriers to clear its door.';
    case Status.noWorker:
    case Status.noTool:
      return 'Waiting for a smith.';
    default:
      return `${STATUS_WORDS[status]}.`;
  }
}

/**
 * What a smithy of one's own is forging, or would forge next and what it
 * waits for, and whom it is for; null for any other building. Always three
 * lines, so the panel keeps its shape as the smith starts and stops.
 */
export function forgeView(b: BuildingSnap): ForgeView | null {
  if (b.type !== BuildingTypeId.smithy || b.state !== BuildingState.built) {
    return null;
  }
  if (b.paused) {
    return {
      good: 0,
      head: 'Paused',
      progress: 0,
      inHand: false,
      wait: 'Resume it to forge again.',
      why: '',
    };
  }
  const plan = b.forge;
  const made = goodEntries(
    buildingDef(b.type).recipes[plan.recipe]?.outputs ?? {},
  )[0]?.[0];
  if (made === undefined) {
    return {
      good: 0,
      head: 'Resting',
      progress: 0,
      inHand: false,
      wait: 'Everything on your list is in store.',
      why: 'Nobody waits for a tool or weapon either.',
    };
  }
  const name = goodDef(made).name.toLowerCase();
  return {
    good: made,
    head: plan.inHand ? `Forging: ${name}` : `Next: ${name}`,
    progress: plan.inHand ? b.progress01 : 0,
    inHand: plan.inHand,
    wait: plan.inHand ? '' : forgeWait(b),
    why: forgeWhy(plan),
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
  // A harbour takes coin only as it buys, so it is shown only when short.
  if (b.type === BuildingTypeId.harbour && b.status === Status.noInput) {
    const have = b.inputs[GoodId.coin] ?? 0;
    lines.push({
      good: GoodId.coin,
      need: SALTPETRE_PRICE,
      have,
      missing: true,
    });
  }
  if (def.workers > 0 && professionDef(def.worker).heavy) {
    const have = FOOD_GOODS.reduce((n, g) => n + (b.inputs[g] ?? 0), 0);
    lines.push({
      good: 0,
      need: 1,
      have,
      // Only when the worker is stopped for want of it: a last meal still
      // covers cycles with nothing on the shelf (heavyFood.ts).
      missing: b.status === Status.noFood,
    });
  }
  return lines;
}

/** Materials a site or an upgrade still waits for. */
export function stillNeeded(b: BuildingSnap): [Good, number][] {
  return goodEntries(b.needs).filter(([, n]) => n > 0);
}

export interface UpgradeOffer {
  def: UpgradeDef;
  /** Why it is not open yet, or null. */
  lock: string | null;
}

/** Whether the seat has, or is installing, an upgrade it may have only
 * one of. */
function usedUp(
  b: BuildingSnap,
  upgrade: UpgradeDef,
  buildings: Iterable<BuildingSnap>,
): boolean {
  if (!upgrade.oncePerPlayer) return false;
  for (const other of buildings) {
    if (
      other.owner === b.owner &&
      (other.upgrade === upgrade.id || other.upgrades.includes(upgrade.id))
    ) {
      return true;
    }
  }
  return false;
}

/** A shared one is on every building once it is in, so it is only used up
 * elsewhere while it is going in. */
function usedUpWords(def: UpgradeDef): string {
  return def.shared
    ? `Going in at another ${buildingDef(def.on).name.toLowerCase()}`
    : 'Only once a game, and you have it';
}

/**
 * The upgrades on offer: none while a site, or while one is going in, and
 * not those it has. Given the seat's buildings, a once-a-game one it already
 * has elsewhere says so.
 */
export function upgradeOffers(
  b: BuildingSnap,
  standing: Standing,
  buildings: readonly BuildingSnap[] = [],
): UpgradeOffer[] {
  if (b.state !== BuildingState.built || b.upgrade !== 0) return [];
  return UPGRADE_DEFS.filter(
    u =>
      u.on === b.type &&
      !b.upgrades.includes(u.id) &&
      (u.becomes === undefined || inMatch(u.becomes, standing.mission)),
  ).map(def => ({
    def,
    lock:
      upgradeLock(def, standing) ??
      (usedUp(b, def, buildings) ? usedUpWords(def) : null),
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
    (buildingDef(b.type).recipes.length > 0 ||
      b.type === BuildingTypeId.market ||
      b.type === BuildingTypeId.harbour ||
      b.type === BuildingTypeId.castleTown)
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

/** What a shrine or temple nearby gives this building. */
export function auraBonus(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
  economyPolicy: PolicyId | 0,
): AuraBonus {
  const sources: AuraSource[] = [];
  for (const other of buildings) {
    if (isAtWork(other) && buildingDef(other.type).speedAura > 0) {
      sources.push(other);
    }
  }
  return auraOn(b, sources, economyPolicy);
}

/** What a castle town at work adds to this market's sales. */
export function townBonus(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
): number {
  const atWork = [...buildings].filter(isAtWork);
  return townSaleBonus(b, atWork);
}

/** The markets a castle town reaches. */
export function townReach(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
): number {
  return ownInReach(b, buildings, o => o.type === BuildingTypeId.market).length;
}

/** What warrior-farmer garrisons would add to a crop planted here now. */
export function garrisonBonus(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
  warriorPolicy: PolicyId | 0,
): number {
  if (b.type !== BuildingTypeId.ricePaddy || b.state !== BuildingState.built) {
    return 0;
  }
  const posts = [...buildings]
    .filter(other => other.state === BuildingState.built)
    .map(other => ({
      type: other.type,
      owner: other.owner,
      x: other.x,
      y: other.y,
      ashigaru: other.troops.filter(t => t.kind === UnitTypeId.ashigaru).length,
    }));
  return farmerBonus(b, posts, warriorPolicy);
}

export interface ReachLine {
  /** Its owner's finished buildings in reach that it concerns. */
  count: number;
  /** Of those, how many are done (surveyed paddies). */
  done: number;
}

function ownInReach(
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

/** How many workplaces a shrine or temple helps: those lit on the ground. */
export function auraReach(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
  economyPolicy: PolicyId | 0,
): number {
  return reachOf(b, buildings, economyPolicy)?.helped.length ?? 0;
}

/** The paddies a scribe reaches, and how many it has surveyed. */
export function paddyReach(
  b: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
): ReachLine {
  const paddies = ownInReach(
    b,
    buildings,
    other => other.type === BuildingTypeId.ricePaddy,
  );
  return {count: paddies.length, done: paddies.filter(p => p.surveyed).length};
}

/** Whom the next tea ceremony here would raise, as the sim will judge it. */
export function ceremonyLine(
  house: BuildingSnap,
  buildings: Iterable<BuildingSnap>,
): string {
  const waiting = [...buildings].filter(
    b => b.owner === house.owner && b.troops.some(mayBeHonoured),
  );
  const at = nearestTo(house, waiting);
  if (!at) {
    return 'No samurai at rank 2 or 3 is in a garrison: a ceremony now gives prestige only.';
  }
  const rank = Math.min(...at.troops.filter(mayBeHonoured).map(t => t.rank));
  return `Next: a samurai in the nearest ${buildingDef(at.type).name.toLowerCase()} that has one rises from rank ${rank} to ${rank + 1}.`;
}

export interface SaleLine {
  good: Good;
  /** Coin the next sale fetches. */
  price: number;
}

/** What a market can sell, at what the seat would get for it now. */
export function saleLines(
  priceCut: GoodAmounts,
  economyPolicy: PolicyId | 0,
  town = 0,
): SaleLine[] {
  return SELLABLE_GOODS.map(good => ({
    good,
    price: salePrice(good, priceCut, economyPolicy, town),
  }));
}
