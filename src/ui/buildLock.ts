/**
 * Whether a building or an upgrade is open to a seat, and if not, the words
 * that say what would open it (hand-off sections 5, 6 and 8). The sim does
 * not enforce tiers yet (task 2C); the menu greys by the same rules.
 */
import type {BuildingDef} from '../sim/defs/buildings';
import type {UpgradeDef} from '../sim/defs/upgrades';
import type {PlacementProblem} from '../sim/footprint';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as Policy from '../sim/ids/policyIdEnum.ts';
import * as Site from '../sim/ids/siteRuleEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {
  BuildingTypeId as BuildingType,
  PolicyId,
  SiteRule,
  TierId,
} from '../sim/ids/types';

/** What a seat has, as far as unlocking goes. */
export interface Standing {
  /** Highest tier ever unlocked. */
  tier: TierId;
  /** Types of the seat's finished buildings. */
  owned: ReadonlySet<BuildingType>;
  warriorPolicy: PolicyId | 0;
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

/** The building that opens a tier. A castle also does a fort's work, since
 * a fort is upgraded into one. */
function tierLock(tier: TierId, standing: Standing): string | null {
  if (tier === Tier.village) return null;
  const castle = standing.owned.has(BuildingTypeId.castle);
  if (tier === Tier.province) {
    if (castle) return null;
    return standing.tier >= tier ? 'Needs a castle again' : 'Needs a castle';
  }
  if (castle || standing.owned.has(BuildingTypeId.fort)) return null;
  return standing.tier >= tier ? 'Needs a fort again' : 'Needs a fort';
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

/** What a building's ground must be, for the menu and the placing hint. */
export function siteWords(def: BuildingDef): string {
  return SITE_WORDS[def.site];
}

export function sizeLetter(def: BuildingDef): string {
  return ['', 'S', 'M', 'L'][def.size]!;
}

/** Why the ground under the pointer will not do. */
export const PLACEMENT_WORDS: Readonly<Record<PlacementProblem, string>> = {
  outOfBounds: 'Off the map',
  occupied: 'Something is in the way',
  badGround: 'This ground cannot be built on',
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
};
