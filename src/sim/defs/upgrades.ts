/**
 * In-place upgrades (hand-off section 6). A building that becomes another
 * type stands on the same tiles: the two must share a footprint size.
 */
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, TierId, UpgradeId} from '../ids/types.ts';
import * as U from '../ids/upgradeIdEnum.ts';
import type {GoodAmounts} from './goods.ts';

export interface UpgradeDef {
  id: UpgradeId;
  key: string;
  name: string;
  on: BuildingTypeId;
  tier: TierId;
  cost: GoodAmounts;
  /** The building becomes this type, keeping its garrison. */
  becomes?: BuildingTypeId;
  oncePerPlayer: boolean;
  /** Bought at one, it goes into every building of that type the seat has,
   * and those it finishes later, for as long as it holds one with it. */
  shared: boolean;
}

function upgrade(
  id: UpgradeId,
  key: string,
  name: string,
  on: BuildingTypeId,
  tier: TierId,
  cost: GoodAmounts,
  extra: {
    becomes?: BuildingTypeId;
    oncePerPlayer?: boolean;
    shared?: boolean;
  } = {},
): UpgradeDef {
  return {
    id,
    key,
    name,
    on,
    tier,
    cost,
    oncePerPlayer: false,
    shared: false,
    ...extra,
  };
}

/** In id order. */
export const UPGRADE_DEFS: readonly UpgradeDef[] = [
  upgrade(
    U.fort,
    'fort',
    'Fort',
    B.watchtower,
    Tier.village,
    {[Good.log]: 2, [Good.stone]: 3},
    {becomes: B.fort},
  ),
  upgrade(
    U.castle,
    'castle',
    'Castle',
    B.fort,
    Tier.domain,
    {[Good.log]: 3, [Good.stone]: 5, [Good.pigIron]: 2},
    {becomes: B.castle},
  ),
  upgrade(
    U.irrigationWeir,
    'irrigationWeir',
    'Irrigation weir',
    B.ricePaddy,
    Tier.domain,
    {[Good.log]: 2, [Good.stone]: 2},
  ),
  upgrade(
    U.fertilising,
    'fertilising',
    'Fertilising',
    B.ricePaddy,
    Tier.domain,
    {
      [Good.log]: 1,
    },
  ),
  upgrade(
    U.foldedSteel,
    'foldedSteel',
    'Folded steel',
    B.swordsmith,
    Tier.province,
    {[Good.steel]: 2},
    // One purchase for all the seat's swordsmiths: nothing to buy twice.
    {oncePerPlayer: true, shared: true},
  ),
  upgrade(U.stoneWalls, 'stoneWalls', 'Stone walls', B.castle, Tier.province, {
    [Good.stone]: 6,
  }),
  upgrade(
    U.volleyDrill,
    'volleyDrill',
    'Volley drill',
    B.castle,
    Tier.province,
    {[Good.gunpowder]: 4, [Good.coin]: 10},
    {oncePerPlayer: true},
  ),
];

export const UPGRADE_IDS: readonly UpgradeId[] = UPGRADE_DEFS.map(d => d.id);

export function upgradeDef(id: UpgradeId): UpgradeDef {
  return UPGRADE_DEFS[id - 1]!;
}

/** A building being upgraded works at this share of its speed. */
export const UPGRADING_SPEED = 0.5;
/** Irrigation: yield bonus. Paddy bonuses multiply together. */
export const IRRIGATION_YIELD = 1.5;
export const FERTILISING_YIELD = 1.25;
export const FERTILISING_ASH_PER_YEAR = 2;
export const SURVEY_YIELD = 1.25;
export const STONE_WALLS_HP = 1.25;
