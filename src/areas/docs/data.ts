/**
 * The cross-reference graph the guide walks: every "made by", "used by",
 * "worked by" and "armed with" line, derived from the defs at module load.
 * Nothing here is authored: a building, good or unit shows up on these pages
 * the moment its def exists, with the numbers the sim runs on. Where a good
 * is used by a rule rather than a table row (rice for recruits, sake for
 * promotions), the rule's own constant is read, so the number cannot drift.
 */
import {
  BUILDING_DEFS,
  type BuildingDef,
  type RecipeDef,
} from '../../sim/defs/buildings';
import {MUSKET_AMMO, RAID_CARRY, SAKE_MAX_RANK} from '../../sim/defs/combat';
import {
  FOOD_GOODS,
  HEAVY_CYCLES_PER_FOOD,
  RECRUIT_RICE,
  START_STOCK,
} from '../../sim/defs/economy';
import {GOOD_IDS, goodEntries, type GoodAmounts} from '../../sim/defs/goods';
import {PACK_HORSES_PER_STABLE} from '../../sim/defs/logistics';
import {
  CASTLE_TOWN_COIN_PER_MINUTE,
  SALTPETRE_PER_POWDER_MILL,
  SALTPETRE_PRICE,
} from '../../sim/defs/market';
import {PROFESSION_DEFS, type ProfessionDef} from '../../sim/defs/professions';
import {
  PADDY_LOAD,
  PADDY_LOADS,
  TEA_PER_YEAR,
  YEAR_TICKS,
} from '../../sim/defs/seasons';
import {TICKS_PER_SECOND} from '../../sim/defs/time';
import {UNIT_DEFS} from '../../sim/defs/units';
import {FERTILISING_ASH_PER_YEAR, UPGRADE_DEFS} from '../../sim/defs/upgrades';
import * as B from '../../sim/ids/buildingTypeIdEnum.ts';
import * as Good from '../../sim/ids/goodIdEnum.ts';
import type {
  BuildingTypeId,
  GoodId,
  TierId,
  UnitTypeId,
  UpgradeId,
} from '../../sim/ids/types';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {TRADE_GOODS} from '../../sim/market';
import type {TopicKey} from './routes';

/** "12 s", "2.5 s", "1 min 30 s", "8 min". */
export function fmtTicks(ticks: number): string {
  const s = ticks / TICKS_PER_SECOND;
  if (s < 60) return `${Number(s.toFixed(2))} s`;
  const whole = Math.round(s);
  const m = Math.floor(whole / 60);
  const r = whole % 60;
  return r === 0 ? `${m} min` : `${m} min ${r} s`;
}

/** Goods a minute at full pace, to one decimal where it has one. */
export function perMinute(amount: number, ticks: number): number {
  return (amount * 60 * TICKS_PER_SECOND) / ticks;
}

export function fmtRate(rate: number): string {
  return `${Number(rate.toFixed(1))}/min`;
}

/** A list in prose: "a, b and c". */
export const AND = new Intl.ListFormat('en', {type: 'conjunction'});

export function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

/** The tier a recipe opens at: its own, where later than its building's. */
export function recipeTier(def: BuildingDef, recipe: RecipeDef): TierId {
  return Math.max(def.tier, recipe.tier ?? def.tier) as TierId;
}

/** What a building's crops bring in over a year. */
export function yearlyCrop(id: BuildingTypeId): GoodAmounts {
  if (id === B.ricePaddy) {
    const year: GoodAmounts = {};
    for (const [good, n] of goodEntries(PADDY_LOAD)) {
      year[good] = n * PADDY_LOADS;
    }
    return year;
  }
  if (id === B.teaPlantation) return {[Good.tea]: TEA_PER_YEAR};
  return {};
}

export type Source =
  | {kind: 'recipe'; building: BuildingTypeId; recipe: RecipeDef; n: number}
  | {kind: 'crop'; building: BuildingTypeId; n: number}
  | {kind: 'start'; n: number}
  | {kind: 'rule'; building?: BuildingTypeId; words: string};

export type Use =
  | {kind: 'build'; building: BuildingTypeId; n: number}
  | {kind: 'upgrade'; upgrade: UpgradeId; n: number}
  | {kind: 'recipe'; building: BuildingTypeId; recipe: RecipeDef; n: number}
  | {kind: 'tool'; trade: ProfessionDef}
  | {kind: 'arms'; unit: UnitTypeId; n: number}
  | {
      kind: 'rule';
      building?: BuildingTypeId;
      unit?: UnitTypeId;
      topic?: TopicKey;
      words: string;
    };

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function buildSources(): Map<GoodId, Source[]> {
  const map = new Map<GoodId, Source[]>();
  for (const def of BUILDING_DEFS) {
    for (const recipe of def.recipes) {
      for (const [good, n] of goodEntries(recipe.outputs)) {
        push(map, good, {kind: 'recipe', building: def.id, recipe, n});
      }
    }
    for (const [good, n] of goodEntries(yearlyCrop(def.id))) {
      push(map, good, {kind: 'crop', building: def.id, n});
    }
  }
  for (const [good, n] of goodEntries(START_STOCK)) {
    push(map, good, {kind: 'start', n});
  }
  push(map, Good.coin, {
    kind: 'rule',
    building: B.market,
    words: 'selling goods.',
  });
  // Raided rice goes to the raider's stores (systems/plunder.ts).
  push(map, Good.rice, {
    kind: 'rule',
    words: `Raids: soldiers carry off up to ${RAID_CARRY} each from a rival’s rice paddy or store, and set it down in yours (War).`,
  });
  push(map, Good.coin, {
    kind: 'rule',
    building: B.castleTown,
    words: `${CASTLE_TOWN_COIN_PER_MINUTE} a minute while a merchant works there.`,
  });
  push(map, Good.saltpetre, {
    kind: 'rule',
    building: B.harbour,
    // saltpetreShort (sim/systems/harbour.ts) counts every pile, load and boat.
    words: `shipped in, ${SALTPETRE_PRICE} coin each (less under free markets), paid with coin carriers bring, until you hold ${SALTPETRE_PER_POWDER_MILL} for each powder mill at work.`,
  });
  for (const good of TRADE_GOODS) {
    push(map, good, {
      kind: 'rule',
      building: B.market,
      words: 'bought for coin.',
    });
  }
  return map;
}

function buildUses(): Map<GoodId, Use[]> {
  const map = new Map<GoodId, Use[]>();
  for (const def of BUILDING_DEFS) {
    for (const [good, n] of goodEntries(def.cost)) {
      push(map, good, {kind: 'build', building: def.id, n});
    }
    for (const recipe of def.recipes) {
      for (const [good, n] of goodEntries(recipe.inputs)) {
        push(map, good, {kind: 'recipe', building: def.id, recipe, n});
      }
    }
  }
  for (const def of UPGRADE_DEFS) {
    for (const [good, n] of goodEntries(def.cost)) {
      push(map, good, {kind: 'upgrade', upgrade: def.id, n});
    }
  }
  for (const trade of PROFESSION_DEFS) {
    if (trade.tool) push(map, trade.tool, {kind: 'tool', trade});
  }
  for (const def of UNIT_DEFS) {
    for (const [good, n] of goodEntries(def.equipment ?? {})) {
      push(map, good, {kind: 'arms', unit: def.id, n});
    }
  }
  for (const good of FOOD_GOODS) {
    push(map, good, {
      kind: 'rule',
      words: `Eaten by heavy workers: one for every ${HEAVY_CYCLES_PER_FOOD} jobs.`,
    });
  }
  push(map, Good.rice, {
    kind: 'rule',
    topic: 'trades',
    words: `${RECRUIT_RICE} for each new carrier, at the headquarters or a castle.`,
  });
  push(map, Good.rice, {
    kind: 'rule',
    topic: 'war',
    words:
      // payStipends (sim/systems/policies.ts) skips a mission's camp.
      'Soldiers’ stipends: samurai under either army policy, ashigaru and musketeers only under the warrior-class policy; a mission’s camp pays none.',
  });
  push(map, Good.rice, {
    kind: 'rule',
    building: B.castle,
    words: 'eaten while it heals and repairs, or is besieged.',
  });
  push(map, Good.ash, {
    kind: 'rule',
    building: B.ricePaddy,
    words: `${FERTILISING_ASH_PER_YEAR} a year once fertilised.`,
  });
  push(map, Good.sake, {
    kind: 'rule',
    topic: 'war',
    words: `Brought to a garrison, it raises a soldier one rank, up to rank ${SAKE_MAX_RANK} (higher for ashigaru and musketeers with a castle), but not while rice is owed.`,
  });
  push(map, Good.gunpowder, {
    kind: 'rule',
    unit: U.musketeer,
    // A recruit's pouch is empty (soldiers.ts); a mission's mustered
    // musketeers come with it full (muster.ts).
    words: `carries up to ${MUSKET_AMMO}, filled beside or inside your headquarters or a garrisoned building that has some; each shot uses one. One trained in your town has none until then; one a mission brings starts full.`,
  });
  push(map, Good.horse, {
    kind: 'rule',
    building: B.stable,
    words: `it keeps ${PACK_HORSES_PER_STABLE} at work as pack horses, replacing any that die.`,
  });
  push(map, Good.coin, {
    kind: 'rule',
    building: B.market,
    words: 'buying goods.',
  });
  push(map, Good.coin, {
    kind: 'rule',
    building: B.harbour,
    words: 'shipping in saltpetre.',
  });
  for (const good of TRADE_GOODS) {
    push(map, good, {
      kind: 'rule',
      building: B.market,
      words: 'sold for coin.',
    });
  }
  return map;
}

export const SOURCES: ReadonlyMap<GoodId, readonly Source[]> = buildSources();
export const USES: ReadonlyMap<GoodId, readonly Use[]> = buildUses();

/** Where a builder works, who has no building of his own. */
export const BUILDER_WORKPLACE = 'every building site and upgrade';

/** The buildings a trade works in. */
export function workplacesOf(trade: ProfessionDef): BuildingDef[] {
  return BUILDING_DEFS.filter(d => d.worker === trade.id && d.workers > 0);
}

/** Where a carrier is armed: wherever recruits are made. */
export const ARMOURIES: readonly BuildingDef[] = BUILDING_DEFS.filter(
  d => d.recruits,
);

/** The upgrades bought at a building, and the one that made it, if any. */
export function upgradesOn(id: BuildingTypeId): typeof UPGRADE_DEFS {
  return UPGRADE_DEFS.filter(u => u.on === id);
}
export function upgradeInto(
  id: BuildingTypeId,
): (typeof UPGRADE_DEFS)[number] | undefined {
  return UPGRADE_DEFS.find(u => u.becomes === id);
}

/** Every good a seat can be handed, made or bought: all of them should be. */
export const UNSOURCED: readonly GoodId[] = GOOD_IDS.filter(
  g => (SOURCES.get(g) ?? []).length === 0,
);

/** A unit's blows per minute times its damage: its pace in a brawl. */
export function damagePerMinute(id: UnitTypeId): number {
  const def = UNIT_DEFS[id - 1]!;
  return def.attackTicks > 0 ? perMinute(def.damage, def.attackTicks) : 0;
}

/** A year, in words. */
export const YEAR_WORDS = fmtTicks(YEAR_TICKS);
