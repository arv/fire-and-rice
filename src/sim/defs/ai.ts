/**
 * The computer player's tuning (hand-off section 11). The hand-off gives
 * only the 1.5 attack ratio: every other number here is a guess.
 *
 * A difficulty is a profile. The brain (sim/ai/) reads every choice it
 * makes from one, so a new difficulty is a new profile, plus a field here
 * where it has to behave in a way Normal never does.
 */
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as D from '../ids/difficultyEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {BuildingTypeId, DifficultyId, TierId} from '../ids/types.ts';
import {difficultyDef} from './difficulty.ts';
import {minutes, seconds} from './time.ts';

/* How often a seat does each kind of thinking. Each seat runs its own beat,
 * a few ticks off the others', so that no two think on the same tick. */
export const AI_BEAT_TICKS = 20;
export const AI_SEAT_OFFSET = 3;
/** Look around: what the seat sees now, and what it remembers. */
export const AI_SIGHT_SLOT = 0;
/** Command the soldiers: twice a beat. */
export const AI_MILITARY_SLOTS: readonly number[] = [5, 15];
/** Run the town: once every two beats. */
export const AI_ECONOMY_SLOT = 10;
export const AI_ECONOMY_BEATS = 2;

/** "Have this many of these", in order of importance. A step that cannot be
 * taken yet (tier, materials, tools, people, ground) is passed over. */
export interface AiPlanStep {
  building: BuildingTypeId;
  count: number;
  /** Not looked at before the seat has this tier. */
  from: TierId;
}

export interface AiProfile {
  buildOrder: readonly AiPlanStep[];
  /** Sites and upgrades it keeps going at once; each ties up a builder. */
  maxSites: number;
  /** Carriers it keeps back before it gives anybody a trade, in tier I and
   * from tier II. */
  carriersVillage: number;
  carriersDomain: number;
  /** No fort, and so no tier II, before this tick. */
  fortFromTick: number;
  /** Forts and castles it will own, for the room they give. */
  maxForts: number;
  /** When it will turn a fort into a castle. */
  castleFromTick: number;
  /** Irrigation weirs on its paddies. */
  weirs: boolean;
  /** Soldiers it will keep at most. */
  armyMax: number;
  /** No attack before this tick. */
  earliestAttackTick: number;
  /* Strengths below are counted in fresh rank-0 ashigaru. */
  /** It attacks with this many times the defenders' strength... */
  attackRatio: number;
  /** ...and gives an attack up below this many times. */
  retreatRatio: number;
  /** The least it sends against a watchtower, a fort or castle, and a
   * headquarters, whatever it can see of the defenders. */
  raidStrength: number;
  assaultStrength: number;
  headquartersStrength: number;
  /** Soldiers it assumes there are that it cannot see: about any building,
   * and about a headquarters, where soldiers are made. */
  unseenGuard: number;
  headquartersGuard: number;
  /** Soldiers that stay at home while a raid goes out. */
  homeGuard: number;
}

const NORMAL_BUILD_ORDER: readonly AiPlanStep[] = [
  village(B.woodcutter, 1),
  village(B.ricePaddy, 1),
  village(B.woodcutter, 2),
  village(B.ricePaddy, 2),
  village(B.quarry, 1),
  village(B.ricePaddy, 3),
  village(B.fishery, 1),
  village(B.woodcutter, 3),
  village(B.fishery, 2),
  village(B.watchtower, 1),
  village(B.fort, 1),
  // Nothing below is looked at before tier II, so that the village does not
  // spend what the fort needs.
  domain(B.forester, 1),
  domain(B.charcoalKiln, 1),
  domain(B.ironSandPit, 1),
  domain(B.charcoalKiln, 2),
  domain(B.tatara, 1),
  domain(B.smithy, 1),
  domain(B.forester, 2),
  domain(B.woodcutter, 4),
  domain(B.scribeHouse, 1),
  domain(B.ricePaddy, 4),
  domain(B.forester, 3),
  domain(B.stable, 1),
  domain(B.ricePaddy, 5),
  domain(B.watchtower, 2),
  domain(B.quarry, 2),
  domain(B.ricePaddy, 6),
  domain(B.shrine, 1),
  domain(B.sakeBrewery, 1),
];

function village(building: BuildingTypeId, count: number): AiPlanStep {
  return {building, count, from: Tier.village};
}

function domain(building: BuildingTypeId, count: number): AiPlanStep {
  return {building, count, from: Tier.domain};
}

function normal(): AiProfile {
  return {
    buildOrder: NORMAL_BUILD_ORDER,
    maxSites: 2,
    carriersVillage: 6,
    carriersDomain: 9,
    fortFromTick: minutes(11),
    maxForts: 3,
    castleFromTick: minutes(22),
    weirs: true,
    armyMax: 28,
    earliestAttackTick: minutes(12),
    attackRatio: 1.5,
    retreatRatio: 0.8,
    raidStrength: 6,
    assaultStrength: 10,
    headquartersStrength: 14,
    unseenGuard: 2,
    headquartersGuard: 5,
    homeGuard: 3,
  };
}

/**
 * The profile a computer seat plays by; 0 (no difficulty named) is Normal.
 * Easy and Hard are not built yet and play Normal's game. The one thing of
 * theirs that already holds is the difficulty table's earliest attack, so
 * that a seat set to Easy does not raid before its time.
 */
export function aiProfile(difficulty: DifficultyId | 0): AiProfile {
  const def = difficultyDef(difficulty === 0 ? D.normal : difficulty);
  const base = normal();
  return {
    ...base,
    earliestAttackTick: Math.max(
      base.earliestAttackTick,
      def.earliestAttackTick,
    ),
  };
}

/* Where things stand, in tiles. */
/** A soldier this near one of its buildings is at home. */
export const AI_HOME_RADIUS = 18;
/* An enemy soldier is a threat this near a headquarters or a military
 * building... */
export const AI_THREAT_RADIUS = 12;
/** ...and this near anything else. Outlying pits and quarries stand close to
 * a rival's: a guard at his own is no attack on this one. */
export const AI_OUTPOST_RADIUS = 6;
/** A defender that chases somebody this far past the spot it was sent to is
 * called back. */
export const AI_LEASH = 10;
/** It leaves an outlying building to its fate rather than send in soldiers
 * with less than this share of the strength they would meet. */
export const AI_OUTPOST_STAND = 0.8;
/** Enemy soldiers this near a target defend it. */
export const AI_DEFENCE_RADIUS = 14;
/** Spare soldiers wait within this of the rally point... */
export const AI_RALLY_RADIUS = 7;
/** ...which lies this far from the headquarters, towards the enemy. */
export const AI_RALLY_DISTANCE = 9;
/** A watchtower goes about this far out, towards the enemy. */
export const AI_TOWER_DISTANCE = 15;
/** Nothing goes up this near a rival building it knows of: guards that
 * close would take each other for raiders. */
export const AI_RIVAL_ROOM = 14;
/** What a tile further from the middle of the map is worth to an iron-sand
 * pit, against a tile further from home. The sand all lies between the
 * seats, and the middle is where they all meet. */
export const AI_PIT_SAFETY = 0.8;
/** How far from the headquarters it looks for room to build... */
export const AI_BUILD_REACH = 36;
/** ...and for the ground a pit, quarry or fishery needs. */
export const AI_RESOURCE_REACH = 64;
/** A scout stops this far short of a rival's headquarters... */
export const AI_SCOUT_SHORT = 15;
/** ...and turns back when a rival soldier is this near. */
export const AI_SCOUT_FLEE = 8;
/** Soldiers it has before it sends one to look at a rival... */
export const AI_SCOUT_SOLDIERS = 6;
/** ...and how long before it may attack that it starts to. */
export const AI_SCOUT_BEFORE_TICKS = minutes(2);
/** How far round its headquarters it looks before it needs to. */
export const AI_HOME_SCOUT_RADIUS = 20;

/* Soldiers. */
/** Below this share of its health a soldier goes in to heal and sits an
 * attack out. */
export const AI_FIT_HEALTH = 0.6;
/** Above this one it is healed and can come out. */
export const AI_HEALED = 0.95;
/* Another raid, and another look at a rival, wait this long. A brain that
 * has just been made does not know when the last one was. */
export const AI_RAID_GAP_TICKS = minutes(3);
export const AI_RESCOUT_TICKS = minutes(4);
/** How long it remembers what turned it back from a building. */
export const AI_REPULSED_TICKS = minutes(8);
/* An empty building with enemy soldiers this near gets no new worker, nor
 * for a while after they were last seen there. */
export const AI_DANGER_RADIUS = 8;
export const AI_DANGER_TICKS = seconds(90);

/* Stocks. A converter rests above the first number and works again below the
 * second, so that logs, rock and trees are not turned into heaps nobody
 * wants. */
export interface AiStockBand {
  full: number;
  low: number;
}
export const AI_LOG_BAND: Readonly<AiStockBand> = {full: 40, low: 24};
export const AI_STONE_BAND: Readonly<AiStockBand> = {full: 28, low: 16};
export const AI_CHARCOAL_BAND: Readonly<AiStockBand> = {full: 12, low: 5};
export const AI_IRON_SAND_BAND: Readonly<AiStockBand> = {full: 12, low: 5};
export const AI_PIG_IRON_BAND: Readonly<AiStockBand> = {full: 8, low: 4};
/** Rice: below `low` the brewery rests; above `full` it works. */
export const AI_BREWING_RICE: Readonly<AiStockBand> = {full: 20, low: 10};
/** Rice in store before a brewery is worth building. */
export const AI_BREWERY_RICE = 24;
/** Logs it will not spend while fewer than two woodcutters work: enough to
 * build one. */
export const AI_LOG_RESERVE = 2;
/** What an irrigation weir is only started with: this much to spare. */
export const AI_WEIR_SPARE = 5;
/** Room it likes to have under the population cap before it makes more. */
export const AI_CAP_ROOM = 3;
/** Spears it has the smithy keep ahead while the army is short. */
export const AI_SPEARS_AHEAD = 3;
/** A build the sim turned down is not asked for again at that spot for this
 * long. */
export const AI_BAD_SPOT_TICKS = minutes(3);
/** After finding no ground for a building, it looks again this much
 * later. */
export const AI_NO_GROUND_TICKS = seconds(20);
