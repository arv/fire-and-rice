/**
 * Whether a building or an upgrade is open to a seat, and if not, the words
 * that say what would open it (hand-off sections 5, 6 and 8). A mission's
 * own list is apart: nothing in the match opens what it leaves out, so the
 * menu does not show it at all.
 */
import {BUILDING_DEFS, type BuildingDef} from '../sim/defs/buildings';
import {missionAllows} from '../sim/defs/missions';
import type {UpgradeDef} from '../sim/defs/upgrades';
import type {PlacementProblem} from '../sim/footprint';
import * as Size from '../sim/ids/footprintSizeEnum.ts';
import * as Policy from '../sim/ids/policyIdEnum.ts';
import * as Site from '../sim/ids/siteRuleEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  BuildMenuTab,
  GoodId,
  PolicyId,
  SiteRule,
  TierId,
} from '../sim/ids/types';
import {tradeLock} from '../sim/market';
import {tierOpenedBy} from '../sim/tiers';

/** What a seat has, as far as unlocking goes. */
export interface Standing {
  /** Highest tier ever unlocked. */
  tier: TierId;
  /** Types of the seat's finished buildings. */
  owned: ReadonlySet<BuildingType>;
  warriorPolicy: PolicyId | 0;
  /** The campaign mission being played; absent in any other match. */
  mission?: number;
}

export const NOT_IN_MISSION = 'Not in this mission';

/** Whether the match has this building at all. */
export function inMatch(type: BuildingType, mission?: number): boolean {
  return mission === undefined || missionAllows(mission, type);
}

/** What a tab of the build menu shows. */
export function menuBuildings(
  tab: BuildMenuTab,
  mission?: number,
): BuildingDef[] {
  return BUILDING_DEFS.filter(
    d => d.buildable && d.tab === tab && inMatch(d.id, mission),
  );
}

export const TIER_NAMES: Readonly<Record<TierId, string>> = {
  [Tier.village]: 'Village',
  [Tier.domain]: 'Domain',
  [Tier.province]: 'Province',
};

export const POLICY_NAMES: Readonly<Record<PolicyId, string>> = {
  [Policy.guilds]: 'Guilds',
  [Policy.freeMarkets]: 'Free markets',
  [Policy.warriorFarmers]: 'Warrior-farmers',
  [Policy.warriorClass]: 'Warrior class',
};

/** Why the seat cannot place or order something of this tier now: the
 * rule the sim enforces (sim/tiers.ts), in words. */
function tierLock(tier: TierId, standing: Standing): string | null {
  if (tier <= tierOpenedBy(standing.owned)) return null;
  const needs = tier === Tier.province ? 'castle' : 'fort';
  return standing.tier >= tier ? `Needs a ${needs} again` : `Needs a ${needs}`;
}

function policyLock(policy: PolicyId, standing: Standing): string | null {
  return standing.warriorPolicy === policy
    ? null
    : `Needs the ${POLICY_NAMES[policy].toLowerCase()} policy`;
}

/** Why the building cannot be placed, or null if it can. */
export function buildingLock(
  def: BuildingDef,
  standing: Standing,
): string | null {
  // The keys can still ask for a building the menu leaves out.
  if (!inMatch(def.id, standing.mission)) return NOT_IN_MISSION;
  const reasons = [
    tierLock(def.tier, standing),
    def.requiresPolicy ? policyLock(def.requiresPolicy, standing) : null,
  ].filter(r => r !== null);
  return reasons.length > 0 ? reasons.join('. ') : null;
}

export function upgradeLock(
  upgrade: UpgradeDef,
  standing: Standing,
): string | null {
  // Upgrading into a castle is how the first one comes about, so only the
  // upgrade's own tier gates it, not the tier of what it becomes.
  return tierLock(upgrade.tier, standing);
}

/** Why the seat may not sell or buy a good now, or null if it may: the
 * rule the sim enforces (sim/market.ts), in words. */
export function tradeLockWords(
  good: GoodId,
  standing: Standing,
): string | null {
  const lock = tradeLock(
    good,
    tierOpenedBy(standing.owned),
    // No mission has a number this low, so every building is allowed.
    standing.mission ?? -1,
  );
  if (lock === 0) return null;
  return lock === 'mission' ? NOT_IN_MISSION : tierLock(lock, standing);
}

const SITE_WORDS: Readonly<Record<SiteRule, string>> = {
  [Site.buildable]: 'Flat ground',
  [Site.wetFlat]: 'Wet flat land',
  [Site.hillside]: 'Hillside',
  [Site.byWater]: 'By water',
  [Site.coast]: 'On the coast',
  [Site.onRock]: 'By rock or sulfur',
  [Site.onIronSand]: 'On iron sand',
  [Site.besideCastle]: 'Beside a castle',
};

/** What a building's ground must be, for the menu and the placing hint. Small
 * and medium buildings stand on hillside as well as flat land, and small ones
 * between the trees of a forest (footprint.ts groundTakes); a large one's
 * footprint spans too much of a hillside's rise (MAX_SPREAD). */
export function siteWords(def: BuildingDef): string {
  if (def.site === Site.buildable && def.size === Size.S) {
    return 'Flat, sloped or forest ground';
  }
  if (def.site === Site.buildable && def.size === Size.M) {
    return 'Flat or sloped ground';
  }
  return SITE_WORDS[def.site];
}

/** The ground it takes, in tiles. Not the design's S, M and L: a lone
 * letter on a card reads as its shortcut. */
export function footprintWords(def: BuildingDef): string {
  return `${def.size}×${def.size}`;
}

/** Why the ground under the pointer will not do. */
export const PLACEMENT_WORDS: Readonly<Record<PlacementProblem, string>> = {
  outOfBounds: 'Off the map',
  occupied: 'Something is in the way',
  badGround: 'This ground cannot be built on',
  onMountain: 'The mountain is too steep to build on',
  inForest: 'Only small buildings go in a forest',
  tooSteep: 'Too steep for this size',
  doorBlocked: 'The door would be blocked',
  coversDoor: 'It would wall in a neighbour’s door',
  needsWetFlat: 'Needs wet flat land',
  needsHillside: 'Needs a hillside',
  needsWater: 'Needs water beside it',
  needsCoast: 'Needs the coast',
  needsRock: 'Needs rock or sulfur nearby',
  needsIronSand: 'Needs iron sand',
  needsCastle: 'Needs a castle beside it',
  noRoomToTurn: 'Turned, it needs open ground along its sides',
  besideTurned: 'A turned building needs that room',
};
