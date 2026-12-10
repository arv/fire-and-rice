import type {BuildingSnap, PlayerSnap, TroopSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {RECRUIT_RICE, type SmithyTarget} from '../sim/defs/economy';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
/**
 * What the panel says about people, worked out from snapshots and defs
 * (PeoplePanel.tsx draws it): new carriers, soldiers on order, who is in a
 * garrison, and what the smithies keep.
 */
import {FARMER_SAMURAI_CAP} from '../sim/defs/policies';
import {unitDef, UNIT_DEFS} from '../sim/defs/units';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as PolicyId from '../sim/ids/policyIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {TierId, UnitTypeId} from '../sim/ids/types';
import * as UnitType from '../sim/ids/unitTypeIdEnum.ts';

/** The soldiers the headquarters and castles arm. */
export const SOLDIER_TYPES: readonly UnitTypeId[] = UNIT_DEFS.filter(
  u => u.soldier,
).map(u => u.id);

/** Carriers appear here and soldiers are armed here. */
export function isRecruiting(b: BuildingSnap): boolean {
  return b.state === BuildingState.built && buildingDef(b.type).recruits;
}

/** The pile such a building pays and arms from: the headquarters' store, or
 * what has been brought to a castle. */
export function armoury(b: BuildingSnap): GoodAmounts {
  return buildingDef(b.type).store === 'all' ? b.stock : b.inputs;
}

/** Whether warrior-farmers' cap refuses another order for this soldier. */
export function atSamuraiCap(
  unit: UnitTypeId,
  me: PlayerSnap | undefined,
): boolean {
  return (
    unit === UnitType.samurai &&
    me?.warriorPolicy === PolicyId.warriorFarmers &&
    me.samurai >= FARMER_SAMURAI_CAP
  );
}

/** Why the next carrier is or is not on the way. */
export function recruitLine(
  b: BuildingSnap,
  me: PlayerSnap | undefined,
): {text: string; waiting: boolean} {
  if (b.paused) return {text: 'Paused', waiting: true};
  if (me && me.population >= me.populationCap) {
    return {text: 'At the population limit', waiting: true};
  }
  if ((armoury(b)[GoodId.rice] ?? 0) < RECRUIT_RICE) {
    return {text: 'Waiting for rice', waiting: true};
  }
  return {text: `A carrier costs ${RECRUIT_RICE} rice`, waiting: false};
}

export function queued(b: BuildingSnap, unit: UnitTypeId): number {
  return b.training.filter(u => u === unit).length;
}

/** What the orders here lack, or null if one of them can be filled or none
 * are waiting. */
export function trainingLacks(b: BuildingSnap): string | null {
  if (b.training.length === 0) return null;
  const pile = armoury(b);
  const lacking = new Set<string>();
  for (const unit of new Set(b.training)) {
    const short = goodEntries(unitDef(unit).equipment ?? {})
      .filter(([good, n]) => (pile[good] ?? 0) < n)
      .map(([good]) => goodDef(good).name.toLowerCase());
    if (short.length === 0) return null;
    for (const name of short) lacking.add(name);
  }
  return lackWords(lacking);
}

/** Every good a soldier is armed with, by name, in one order: what is
 * lacking is named in it, so that a shorter list never breaks into more
 * lines than the longest, whose room the panel keeps. */
const ARMS: readonly string[] = [
  ...new Set(
    SOLDIER_TYPES.flatMap(unit =>
      goodEntries(unitDef(unit).equipment ?? {}).map(([good]) =>
        goodDef(good).name.toLowerCase(),
      ),
    ),
  ),
];

const lackWords = (names: ReadonlySet<string>): string =>
  `Waiting for ${ARMS.filter(name => names.has(name)).join(', ')}`;

/** The most `trainingLacks` can say: every soldier on order, and nothing to
 * arm any of them with. The panel keeps its room. */
export const MOST_LACKING = lackWords(new Set(ARMS));

export interface TroopRow {
  kind: UnitTypeId;
  count: number;
  /** Their ranks as words, '' with none of them inside. */
  ranks: string;
}

/** A garrison by type: a line for every kind of soldier, those with nobody
 * inside too, so that the lines stay where they are as soldiers come and
 * go. */
export function troopRows(troops: readonly TroopSnap[]): TroopRow[] {
  return SOLDIER_TYPES.map(kind => {
    const ranks = troops.filter(t => t.kind === kind).map(t => t.rank);
    const low = Math.min(...ranks);
    const high = Math.max(...ranks);
    return {
      kind,
      count: ranks.length,
      ranks:
        ranks.length === 0
          ? ''
          : low === high
            ? `rank ${low}`
            : `ranks ${low}–${high}`,
    };
  });
}

/** The tier at which smithies can make a good, if later than the smithy. */
export function smithingTier(good: number): TierId | null {
  const recipe = buildingDef(BuildingTypeId.smithy).recipes.find(r =>
    goodEntries(r.outputs).some(([g]) => g === good),
  );
  return recipe?.tier && recipe.tier > Tier.village ? recipe.tier : null;
}

/** The list with one line's number to keep changed. */
export function withKeep(
  targets: readonly SmithyTarget[],
  at: number,
  keep: number,
): SmithyTarget[] {
  return targets.map((t, i) => (i === at ? {...t, keep} : {...t}));
}

/** The list with one line a place nearer the top. */
export function movedUp(
  targets: readonly SmithyTarget[],
  at: number,
): SmithyTarget[] {
  const out = targets.map(t => ({...t}));
  if (at > 0 && at < out.length) {
    [out[at - 1], out[at]] = [out[at]!, out[at - 1]!];
  }
  return out;
}
