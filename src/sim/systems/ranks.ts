/**
 * Sake ranks (hand-off section 4): a military building that is brought one
 * sake raises one soldier inside it by a rank, to 2, or to 3 for ashigaru
 * and musketeers once the seat holds a castle. Each rank adds a share of
 * hit points and attack. (Samurai rise further by tea ceremonies, which are
 * not built.) Task 2B.
 */
import {
  RANK_BONUS,
  SAKE_MAX_RANK,
  SAKE_MAX_RANK_WITH_CASTLE,
} from '../defs/combat.ts';
import {addGoods, goodCount} from '../defs/goods.ts';
import {unitDef} from '../defs/units.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import type {Building, Unit, World} from '../world.ts';
import {garrisonOf, isMilitary} from './garrisons.ts';
import {consume} from './logisticsLedger.ts';
import {isUnpaid} from './stipendArrears.ts';

/** A base figure (hit points, damage) at a rank. */
export function atRank(base: number, rank: number): number {
  return base * (1 + RANK_BONUS * rank);
}

function holdsCastle(world: World, owner: Owner): boolean {
  for (const b of world.buildings.values()) {
    if (
      b.owner === owner &&
      !b.dead &&
      b.type === BuildingTypeId.castle &&
      b.state === State.built
    ) {
      return true;
    }
  }
  return false;
}

/** The rank sake can bring this soldier to. */
export function sakeRankCap(world: World, unit: Unit): number {
  const cap =
    unit.kind !== UnitTypeId.samurai && holdsCastle(world, unit.owner)
      ? SAKE_MAX_RANK_WITH_CASTLE
      : SAKE_MAX_RANK;
  return Math.min(cap, unitDef(unit.kind).maxRank);
}

/** The soldiers inside a building who sake would raise, next to rise first:
 * the lowest rank, the longest serving of those. None while the seat's
 * stipends are owed, so no sake is asked for or drunk. */
export function promotable(world: World, b: Building): Unit[] {
  if (isUnpaid(world, b.owner)) return [];
  return garrisonOf(world, b)
    .filter(u => u.rank < sakeRankCap(world, u))
    .sort((a, z) => a.rank - z.rank || a.id - z.id);
}

/** One rank higher, with the hit points to go with it. */
export function promote(unit: Unit): void {
  unit.rank++;
  const max = atRank(unitDef(unit.kind).hp, unit.rank);
  unit.hp += max - unit.maxHp;
  unit.maxHp = max;
}

/** Sake that has arrived is drunk at once. */
export function tickPromotions(world: World): void {
  for (const b of world.buildings.values()) {
    if (!isMilitary(b) || goodCount(b.inputs, Good.sake) === 0) continue;
    const next = promotable(world, b)[0];
    if (!next) continue;
    addGoods(b.inputs, Good.sake, -1);
    consume(world, Good.sake, 1);
    promote(next);
  }
}
