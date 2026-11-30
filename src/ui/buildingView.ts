/**
 * What the building panel says about a building, worked out from its
 * snapshot and its def: the panel only draws this (hand-off section 13).
 */
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef, type RecipeDef} from '../sim/defs/buildings';
import {FOOD_GOODS} from '../sim/defs/economy';
import {goodDef, goodEntries, NO_GOOD} from '../sim/defs/goods';
import {professionDef} from '../sim/defs/professions';
import {UPGRADE_DEFS, type UpgradeDef} from '../sim/defs/upgrades';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import type {BuildingStatus, GoodId} from '../sim/ids/types';
import {upgradeLock, type Standing} from './buildLock';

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
    b.progress01 === 0;
  return {
    text: resting ? 'Nothing to forge' : STATUS_WORDS[status] + named,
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

/** The upgrades on offer: none while a site, or while one is going in. */
export function upgradeOffers(
  b: BuildingSnap,
  standing: Standing,
): UpgradeOffer[] {
  if (b.state !== BuildingState.built || b.upgrade !== 0) return [];
  return UPGRADE_DEFS.filter(u => u.on === b.type).map(def => ({
    def,
    lock: upgradeLock(def, standing),
  }));
}

/** Whether it makes things in cycles, which is what has a progress bar and
 * a productivity figure. */
export function produces(b: BuildingSnap): boolean {
  return (
    b.state === BuildingState.built && buildingDef(b.type).recipes.length > 0
  );
}
