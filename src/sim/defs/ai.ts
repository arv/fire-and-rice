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
import * as Policy from '../ids/policyIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {
  BuildingTypeId,
  DifficultyId,
  PolicyId,
  TierId,
} from '../ids/types.ts';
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
/** Run the town: once every `economyBeats` beats of the profile. */
export const AI_ECONOMY_SLOT = 10;

/** "Have this many of these", in order of importance. A step that cannot be
 * taken yet (tier, materials, tools, people, ground) is passed over. */
export interface AiPlanStep {
  building: BuildingTypeId;
  count: number;
  /** Not looked at before the seat has this tier. */
  from: TierId;
  /** A quarry that is to work a sulfur vent, not rock: it stands where
   * vents are, and counts only for those. */
  sulfur?: boolean;
  /** Only under this policy: what the seat builds to play to its choice. */
  policy?: PolicyId;
  /** Not looked at while the seat has fewer soldiers: a site takes logs
   * before a charcoal kiln does, so a town that goes on growing forges no
   * spears. */
  army?: number;
  /** ...unless it holds this policy. */
  armyUnless?: PolicyId;
}

/** The odds, from 0 to 1, that a seat takes the second of each pair of
 * policies when tier II opens them (hand-off section 8). */
export interface AiPolicyOdds {
  /** A warrior class, over warrior-farmers. */
  warriorClass: number;
  /** Free markets, over guilds. */
  freeMarkets: number;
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
  /** Its first guard. Early on it arms so many before its smithy makes tools
   * for anything new in its plan: a smithy makes the tools somebody waits for
   * before any spear, and a growing town always waits for one. With fewer it
   * keeps them by its headquarters and not at the front (0: the town first,
   * and always at the front). */
  firstGuard: number;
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
  /** The share of a rival's soldiers it saw fall that it takes to be
   * missing from his garrisons (0: it never counts on them gone)... */
  lossBelief: number;
  /** ...and for how long: the time it gives him to arm and send out
   * more. At most AI_LOSS_MEMORY_TICKS. */
  lossTicks: number;
  /** While a rival's army is broken (it has just seen half a castle's
   * garrison of his fall, by its lossBelief) it goes for his headquarters and
   * castle, and with fewer, before he can arm again. Without it, it goes on
   * taking his nearest watchtowers. */
  finishes: boolean;
  /** Beats between two thinks about the town: a slower seat builds slower. */
  economyBeats: number;
  /** Rice it means to hold when winter comes (0: it does not plan for the
   * seasons). From summer to the end of autumn it brews and recruits only
   * from rice above this. */
  winterRice: number;
  /** In autumn it counts the ashigaru of a warrior-farmer rival who are
   * away at the harvest, and strikes at his weakened garrisons. */
  autumnStrike: boolean;
  /** Soldiers it sends each autumn, from the first, to take up a rival's
   * harvest: the rice stacked at a paddy it has seen, else what is in his
   * store (0: it does not raid for rice). They go before it may attack: a
   * raid is for rice, and fights nobody. */
  riceRaiders: number;
  /** It makes muskets (the powder and matchlock line), arms musketeers,
   * fires their volleys and sets out with them on dry days only. */
  muskets: boolean;
  /** It besieges a castle, camped on the way its rice comes, before it
   * storms it. */
  siege: boolean;
  /** How it chooses its two policies. Whatever it chose, it plays to it:
   * see sim/ai/policies.ts. */
  policyOdds: AiPolicyOdds;
  /** It arms no soldier who draws a stipend while its army's stipends would
   * come to more than this share of the rice its paddies grow (Infinity:
   * it arms whom it can, and lets what it cannot pay be owed). */
  stipendShare: number;
}

/** A warrior class may arm samurai without limit: from the third tier, a
 * swordsmith for their swords, and a castle town by the castle for room
 * and coin. */
const SAMURAI_LINE: readonly AiPlanStep[] = [
  under(Policy.warriorClass, province(B.swordsmith, 1)),
  under(Policy.warriorClass, province(B.castleTown, 1)),
];

/** Prestige from the third tier: tea gardens on the hillside, and a tea
 * house whose ceremonies earn it (hand-off section 11). Without them a seat's
 * only prestige is the minute a castle is held. */
const TEA_LINE: readonly AiPlanStep[] = [
  province(B.teaPlantation, 2),
  province(B.teaHouse, 1),
];

const NORMAL_BUILD_ORDER: readonly AiPlanStep[] = [
  // The fort and the ironworks before the rest of the village: a rival who
  // makes spears first is at its gates by minute 8.
  village(B.woodcutter, 1),
  village(B.ricePaddy, 1),
  village(B.woodcutter, 2),
  village(B.ricePaddy, 2),
  village(B.quarry, 1),
  village(B.fishery, 1),
  village(B.fort, 1),
  domain(B.charcoalKiln, 1),
  domain(B.ironSandPit, 1),
  domain(B.tatara, 1),
  domain(B.charcoalKiln, 2),
  domain(B.smithy, 1),
  village(B.woodcutter, 3),
  domain(B.forester, 1),
  village(B.ricePaddy, 3),
  village(B.fishery, 2),
  village(B.watchtower, 1),
  // Free markets put every price up by half: a market early, to sell what
  // the town has over and buy what it lacks.
  under(Policy.freeMarkets, domain(B.market, 1)),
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
  // Guilds sell what is crafted for more, and never for less: a market to
  // sell the sake.
  under(Policy.guilds, domain(B.market, 1)),
  ...TEA_LINE,
  ...SAMURAI_LINE,
];

function under(policy: PolicyId, step: AiPlanStep): AiPlanStep {
  return {...step, policy};
}

/** Steps that wait until the seat has so many soldiers. */
function behind(army: number, steps: readonly AiPlanStep[]): AiPlanStep[] {
  return steps.map(step => ({...step, army}));
}

/** Steps a warrior class does not wait with: its army is what its paddies can
 * pay, and a town that waited would never grow. */
function behindUnlessClass(
  army: number,
  steps: readonly AiPlanStep[],
): AiPlanStep[] {
  return behind(army, steps).map(step => ({
    ...step,
    armyUnless: Policy.warriorClass,
  }));
}

function village(building: BuildingTypeId, count: number): AiPlanStep {
  return {building, count, from: Tier.village};
}

function domain(building: BuildingTypeId, count: number): AiPlanStep {
  return {building, count, from: Tier.domain};
}

function province(
  building: BuildingTypeId,
  count: number,
  sulfur = false,
): AiPlanStep {
  return {building, count, from: Tier.province, ...(sulfur ? {sulfur} : {})};
}

function normal(): AiProfile {
  return {
    buildOrder: NORMAL_BUILD_ORDER,
    maxSites: 2,
    carriersVillage: 6,
    carriersDomain: 9,
    fortFromTick: 0,
    maxForts: 3,
    castleFromTick: minutes(12),
    weirs: true,
    armyMax: 28,
    firstGuard: 8,
    earliestAttackTick: minutes(6),
    attackRatio: 1.5,
    retreatRatio: 0.8,
    raidStrength: 6,
    assaultStrength: 10,
    headquartersStrength: 14,
    unseenGuard: 2,
    headquartersGuard: 5,
    homeGuard: 3,
    // Half of what it saw fall, for a short while: it pushes back after a
    // rout, not after an even trade.
    lossBelief: 0.5,
    lossTicks: minutes(2),
    finishes: false,
    economyBeats: 2,
    winterRice: 0,
    autumnStrike: false,
    riceRaiders: 2,
    muskets: false,
    siege: false,
    policyOdds: {warriorClass: 0.5, freeMarkets: 0.5},
    stipendShare: 1,
  };
}

/** A smaller town, put up one piece at a time: the village, a fort for the
 * second tier, and the iron line for spears. Nothing else. */
const EASY_BUILD_ORDER: readonly AiPlanStep[] = [
  village(B.woodcutter, 1),
  village(B.ricePaddy, 1),
  village(B.woodcutter, 2),
  village(B.ricePaddy, 2),
  village(B.quarry, 1),
  village(B.ricePaddy, 3),
  village(B.fishery, 1),
  village(B.watchtower, 1),
  village(B.fort, 1),
  domain(B.forester, 1),
  domain(B.charcoalKiln, 1),
  domain(B.ironSandPit, 1),
  domain(B.tatara, 1),
  domain(B.smithy, 1),
  domain(B.charcoalKiln, 2),
  domain(B.woodcutter, 3),
  domain(B.ricePaddy, 4),
  domain(B.forester, 2),
  domain(B.shrine, 1),
];

/**
 * For someone new to the game: it builds slowly (one piece of work at a time,
 * thought about a third as often), reaches its fort and castle late, keeps a
 * small army, and does not raise irrigation weirs. It sends nobody out before
 * the design's minute 30 and then only with twice the strength it expects to
 * meet. Everything it does it does by the same rules as Normal: it defends
 * itself and goes on building for ever.
 */
function easy(): AiProfile {
  return {
    ...normal(),
    buildOrder: EASY_BUILD_ORDER,
    maxSites: 1,
    carriersDomain: 7,
    fortFromTick: minutes(9),
    maxForts: 2,
    castleFromTick: minutes(26),
    weirs: false,
    armyMax: 18,
    firstGuard: 0,
    attackRatio: 2,
    economyBeats: 6,
    homeGuard: 4,
    riceRaiders: 0,
    // A player who throws an army away against it is not punished for it.
    lossBelief: 0,
    // The simple choices, and always the same: no stipend to plan for, and
    // no market it would need.
    policyOdds: {warriorClass: 0, freeMarkets: 0},
  };
}

/** Soldiers Hard has before it builds more of a town than arms them, and
 * before its line for muskets. */
const HARD_ARMY = 16;
const HARD_ARMY_FOR_MUSKETS = 18;

/** What a warrior class builds before a second smithy: it arms only whom its
 * paddies can pay, so its town comes first. */
const HARD_CLASS_TOWN: readonly AiPlanStep[] = [
  domain(B.forester, 2),
  domain(B.scribeHouse, 1),
  domain(B.forester, 3),
  domain(B.stable, 1),
  domain(B.watchtower, 2),
  domain(B.quarry, 2),
  domain(B.shrine, 1),
  domain(B.sakeBrewery, 1),
  domain(B.market, 1),
];

/** Soldiers first: a fort and an ironworks at once, then a second smithy and
 * the charcoal for both, and the rest of the town only behind an army. Every
 * site takes logs the kilns wait for, and charcoal is what a town is
 * shortest of. */
const HARD_BUILD_ORDER: readonly AiPlanStep[] = [
  village(B.woodcutter, 2),
  // On its own, so that an empty granary can put it first (adapt.ts).
  village(B.ricePaddy, 1),
  village(B.ricePaddy, 2),
  village(B.quarry, 1),
  village(B.woodcutter, 3),
  village(B.fishery, 1),
  village(B.fort, 1),
  domain(B.ironSandPit, 1),
  domain(B.charcoalKiln, 2),
  domain(B.tatara, 1),
  domain(B.smithy, 1),
  domain(B.ricePaddy, 3),
  domain(B.woodcutter, 4),
  domain(B.forester, 1),
  domain(B.watchtower, 1),
  ...HARD_CLASS_TOWN.map(s => under(Policy.warriorClass, s)),
  domain(B.fort, 2),
  domain(B.charcoalKiln, 3),
  domain(B.smithy, 2),
  domain(B.woodcutter, 6),
  domain(B.ricePaddy, 5),
  ...behindUnlessClass(HARD_ARMY, [
    domain(B.forester, 2),
    domain(B.scribeHouse, 1),
    domain(B.fishery, 2),
    domain(B.forester, 3),
    domain(B.market, 1),
    domain(B.ricePaddy, 6),
    domain(B.quarry, 2),
    domain(B.stable, 1),
    domain(B.shrine, 1),
    domain(B.sakeBrewery, 1),
  ]),
  // The line for muskets, once a castle has opened the third tier: a quarry
  // on a sulfur vent, a powder mill, and a harbour to buy saltpetre from with
  // the coin the market has made. It costs more than it gives a seat that is
  // not yet ahead.
  ...behind(HARD_ARMY_FOR_MUSKETS, [
    province(B.quarry, 3, true),
    province(B.powderMill, 1),
    province(B.harbour, 1),
  ]),
  ...behindUnlessClass(HARD_ARMY_FOR_MUSKETS, TEA_LINE),
  ...SAMURAI_LINE,
];

/**
 * For someone who knows the game: it plans for the seasons (it holds rice
 * back for winter), strikes a warrior-farmer rival in autumn while half his
 * garrisons are away at the harvest, makes muskets and sets out with them
 * only on dry days, and starves a castle out before it storms it. It
 * arms before it grows, keeps a larger army than Normal, and once it has
 * broken a rival's goes straight for his headquarters and castle. It gets no
 * goods it did not make, and it knows only what its seat can see.
 */
function hard(): AiProfile {
  return {
    ...normal(),
    buildOrder: HARD_BUILD_ORDER,
    maxSites: 3,
    // Few hands kept back: each takes a soldier's room under the cap.
    carriersVillage: 5,
    carriersDomain: 6,
    armyMax: 40,
    // Soldiers first: a castle's materials are held back from all else.
    castleFromTick: minutes(16),
    earliestAttackTick: minutes(3),
    attackRatio: 2,
    winterRice: 40,
    autumnStrike: true,
    riceRaiders: 3,
    // Whoever it saw fall is gone, and it storms the walls they left before
    // they are filled again.
    lossBelief: 1,
    lossTicks: minutes(3),
    finishes: true,
    muskets: true,
    siege: true,
    // A warrior class loses most of its matches against warrior-farmers
    // (tools/ai/duel.ts): Hard takes it less often.
    policyOdds: {warriorClass: 0.25, freeMarkets: 0.5},
  };
}

/**
 * The profile a computer seat plays by; 0 (no difficulty named) is Normal.
 * The difficulty table's earliest attack still holds under every profile.
 */
export function aiProfile(difficulty: DifficultyId | 0): AiProfile {
  const id = difficulty === 0 ? D.normal : difficulty;
  const base = id === D.easy ? easy() : id === D.hard ? hard() : normal();
  return {
    ...base,
    earliestAttackTick: Math.max(
      base.earliestAttackTick,
      difficultyDef(id).earliestAttackTick,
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
/** For so long it reckons with the whole of a band it has seen at its town,
 * however few of them are in sight. */
export const AI_BAND_TICKS = seconds(30);
/** It sends nobody off for rice so soon after a band was at its town. */
export const AI_RAID_QUIET_TICKS = minutes(3);
/** Enemy soldiers this near a target defend it. */
export const AI_DEFENCE_RADIUS = 14;
/** How much a headquarters or a castle weighs over anything else as a
 * target while its owner's army is broken (AiProfile.finishes), in the
 * strength an attack needs. */
export const AI_FINISH_PULL = 12;
/** Ground this far round a target is where the buildings that would help
 * defend it stand. For the share of it the seat has never seen, it assumes
 * that share of a castle there. */
export const AI_LOOK_AROUND = 7;
/** Spare soldiers wait within this of the rally point... */
export const AI_RALLY_RADIUS = 7;
/** ...which lies this far from the headquarters, towards the enemy. */
export const AI_RALLY_DISTANCE = 9;
/** ...and this far when they hold to the headquarters itself. */
export const AI_SEAT_DISTANCE = 4;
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

/* Sieges. */
/** A castle is besieged from this far off its walls, outside the reach of
 * what its garrison fires (a volley's range, and a garrison's bonus). */
export const AI_SIEGE_DISTANCE = 9;
/** It storms a castle after this long, or sooner once its walls are down
 * to this share of their strength... */
export const AI_SIEGE_PATIENCE = minutes(8);
export const AI_SIEGE_STORM_HP = 0.6;
/** ...and gives a siege up after this long. */
export const AI_SIEGE_GIVE_UP = minutes(20);
/** A musketeer fires on a soldier this near. */
export const AI_VOLLEY_REACH = 5;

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
/** How long the brain's sight keeps the rival soldiers it saw fall: no
 * profile's lossTicks may be longer. */
export const AI_LOSS_MEMORY_TICKS = minutes(10);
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
/** A quarry that works a sulfur vent rests on this much sulfur: a powder mill
 * takes one in forty-five seconds. */
export const AI_SULFUR_BAND: Readonly<AiStockBand> = {full: 10, low: 4};
export const AI_PIG_IRON_BAND: Readonly<AiStockBand> = {full: 8, low: 4};
/** Swords: one samurai at a time takes one. */
export const AI_SWORD_BAND: Readonly<AiStockBand> = {full: 2, low: 1};
/** Coin: a market buys what the plan lacks from `full` up, and stops at
 * `low`. Below that it is kept for the harbour's saltpetre and for the
 * buildings that cost coin. */
export const AI_COIN_BAND: Readonly<AiStockBand> = {full: 40, low: 25};
/** Fish: a market sells it from `full` up, and stops at `low`, which is kept
 * to eat. */
export const AI_FISH_BAND: Readonly<AiStockBand> = {full: 40, low: 20};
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
/** Until when it arms its first guard before it grows (firstGuard). After
 * that a town short of soldiers must still be able to rebuild. */
export const AI_FIRST_GUARD_TICKS = minutes(15);
/** Matchlocks the smithy keeps ahead, once there is powder to fire them. */
export const AI_MATCHLOCKS_AHEAD = 2;
/** The share of its army a seat arms as musketeers, at most. */
export const AI_MUSKETEER_SHARE = 0.4;
/** Gunpowder in store before it arms a musketeer: the first loads. */
export const AI_POWDER_TO_ARM = 3;
/** A seat arms no soldier who draws a stipend while its store holds less
 * than this many minutes of its army's stipends. */
export const AI_STIPEND_MINUTES = 1;
/** Sake: a seat under the guilds sells it from `full` up, and stops at
 * `low`, which is kept to raise its soldiers' ranks. */
export const AI_SAKE_BAND: Readonly<AiStockBand> = {full: 12, low: 6};

/** How much sooner it raises its fort when the years are fat. */
export const AI_FAT_YEARS_FORT_SOONER = minutes(1);
/** Soldiers more it keeps when the years are fat. */
export const AI_FAT_YEARS_ARMY = 4;

/** A build the sim turned down is not asked for again at that spot for this
 * long. */
export const AI_BAD_SPOT_TICKS = minutes(3);
/** After finding no ground for a building, it looks again this much
 * later. */
export const AI_NO_GROUND_TICKS = seconds(20);
