/**
 * What the tooltips say about the things in the game. Only what the sim does
 * today: whoever builds something that is called unbuilt here changes its
 * words. Numbers come from the sim's tables, so tuning keeps them true.
 */
import type {EditorTool} from '../editor/tools';
import {buildTab, type BuildChord} from '../input/buildKeys';
import type {BuildingSnap} from '../protocol/messages';
import {
  WORK_AREA_REACH,
  buildingDef,
  type RecipeDef,
  FORESTER_PLANT_TICKS,
  TREE_MATURE_TICKS,
  type BuildingDef,
} from '../sim/defs/buildings';
import {
  CEREMONY_MAX_RANK,
  CEREMONY_MIN_RANK,
  CHARGE_COOLDOWN_TICKS,
  CHARGE_DAMAGE_BONUS,
  CHARGE_SPEED,
  CHARGE_TICKS,
  FOLDED_STEEL_START_RANK,
  MUSKET_AMMO,
  RAID_CARRY,
  SIEGE_RADIUS,
  SPEAR_VS_MOUNTED,
  SPEAR_WALL_COUNTER,
  TOWER_ALARM_RADIUS,
  TOWER_BOW_RANGE,
  VOLLEY_HIT_CHANCE,
  VOLLEY_HIT_CHANCE_RAIN,
  VOLLEY_RANGE,
  VOLLEY_RELOAD_DRILLED_TICKS,
  VOLLEY_RELOAD_TICKS,
} from '../sim/defs/combat';
import {
  BASE_POPULATION_CAP,
  DEMOLISH_REFUND,
  HEAVY_CYCLES_PER_FOOD,
  RECRUIT_RICE,
} from '../sim/defs/economy';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import {PACK_HORSES_PER_STABLE} from '../sim/defs/logistics';
import {
  CASTLE_TOWN_COIN_PER_MINUTE,
  CASTLE_TOWN_SALE_BONUS,
  SALE_TICKS,
  SALTPETRE_PER_POWDER_MILL,
  SALTPETRE_PRICE,
} from '../sim/defs/market';
import {
  FARMER_PADDY_BONUS,
  FARMER_PADDY_BONUS_CAP,
  FARMER_PADDY_REACH,
  FARMER_SAMURAI_CAP,
  FREE_MARKET_AURA_FACTOR,
  FREE_MARKET_SALTPETRE_DISCOUNT,
  FREE_MARKET_PRICE_BONUS,
  GUILD_CRAFTED_BONUS,
  UNPAID_DAMAGE_PENALTY,
} from '../sim/defs/policies';
import {
  PRESTIGE_COUNTDOWN_TICKS,
  PRESTIGE_GOAL,
  PRESTIGE_PER_CASTLE_MINUTE,
  PRESTIGE_PER_CEREMONY,
  PRESTIGE_PER_RANK4_SAMURAI,
  PRESTIGE_SAMURAI_RANK,
} from '../sim/defs/prestige';
import {professionDef} from '../sim/defs/professions';
import {
  PADDY_LOADS,
  TEA_PER_YEAR,
  TYPHOON_LOSS,
  TYPHOON_LOSS_IRRIGATED,
  WINTER_WORK_SPEED,
} from '../sim/defs/seasons';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {unitDef} from '../sim/defs/units';
import {
  FERTILISING_ASH_PER_YEAR,
  FERTILISING_YIELD,
  IRRIGATION_YIELD,
  STONE_WALLS_HP,
  SURVEY_YIELD,
  upgradeDef,
} from '../sim/defs/upgrades';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Policy from '../sim/ids/policyIdEnum.ts';
import * as Season from '../sim/ids/seasonIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {
  BuildingStatus,
  BuildingTypeId,
  BuildMenuTab,
  NodeId,
  PolicyId,
  SeasonId,
  TerrainId,
  UnitTypeId,
  UpgradeId,
} from '../sim/ids/types';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import * as Upgrade from '../sim/ids/upgradeIdEnum.ts';
import {
  siteWords,
  TIER_NAMES,
  menuBuildings,
  NOT_IN_MISSION,
} from './buildLock';
import type {TipContent} from './Tooltip';
import {TRIBUTE_PERCENT} from './vassalView';

const seconds = (ticks: number): number => Math.round(ticks / TICKS_PER_SECOND);
const percent = (share: number): number => Math.round(share * 100);
const named = (id: BuildingTypeId): BuildingDef => buildingDef(id);

const PRESTIGE_GOAL_WORDS = PRESTIGE_GOAL.toLocaleString('en-US');
const COUNTDOWN_MINUTES = seconds(PRESTIGE_COUNTDOWN_TICKS) / 60;

/** The prestige figure in the top bar. `deadline` is the match's time
 * limit, in ticks, or -1 for none. */
export function prestigeWords(conquestOnly: boolean, deadline = -1): string {
  const earned = `+${PRESTIGE_PER_CASTLE_MINUTE} a minute per castle, +${PRESTIGE_PER_RANK4_SAMURAI} per samurai reaching rank ${PRESTIGE_SAMURAI_RANK}, +${PRESTIGE_PER_CEREMONY} per tea ceremony.`;
  if (conquestOnly) {
    return `${earned}\nConquest only: prestige cannot win this match.`;
  }
  const race = `The first to ${PRESTIGE_GOAL_WORDS} starts a ${COUNTDOWN_MINUTES}-minute countdown. Still leading with a castle at the end wins.`;
  const limit =
    deadline < 0
      ? ''
      : `\nAt ${Math.round(seconds(deadline) / 60)} minutes the most prestige wins.`;
  return `${earned}\n${race}${limit}`;
}

export const DEADLINE_WORDS =
  'When time runs out, the most prestige wins; on a tie, the stronger army.';

export const COUNTDOWN_WORDS =
  'To stop it, pass their prestige or take their last castle.';
export const SURRENDER_WORDS = 'Give up the match. You are asked first.';
export const SURRENDER_CONFIRM_WORDS =
  'You are out of the match. Your people and buildings are gone.';
export const KEEP_PLAYING_WORDS = 'Close this and play on.';
export const BEGIN_WORDS = 'Start the clock.';
export const BRIEFING_WORDS = 'Mission goals.';
export const CLOSE_BRIEFING_WORDS = 'Close this and play on.';
export const NEXT_MISSION_WORDS = 'Start the next mission.';
export const RETRY_MISSION_WORDS = 'Restart this mission.';
export const LOCKED_MISSION_WORDS = 'Win the previous mission to open it.';
export const TO_MENU_WORDS = 'Back to the start menu.';
export const WATCH_REPLAY_WORDS = 'Watch this match from the start.';
export const REPLAY_WAITS = 'A replay is ready once the match is decided';
export const STANDSTILL = 'Match over.';
export const LOOK_WORDS = 'Close this and look at the map.';
export const STATISTICS_END_WORDS =
  'Your goods over the match, and how the towns compare.';
export const RESULT_BACK_WORDS = 'Return to the result.';
export const TOTAL_GOODS_WORDS = 'Everything your town made, rice included.';
export const TOTAL_RICE_WORDS = 'All the rice your paddies harvested.';
export const TOTAL_PEOPLE_WORDS = 'Most people at once, soldiers included.';
export const TOTAL_KILLED_WORDS = 'Enemy soldiers killed.';
export const TOTAL_LOST_WORDS = 'Your soldiers killed in battle.';
export const TOTAL_ARMY_WORDS = 'Your largest army, counted in new ashigaru.';

/** A pile of goods as words: 'log ×2, stone ×1'. */
export function goodsWords(pile: GoodAmounts): string {
  return goodEntries(pile)
    .map(([good, n]) => `${goodDef(good).name.toLowerCase()} ×${n}`)
    .join(', ');
}

function aura(id: BuildingTypeId): string {
  const def = named(id);
  return `+${percent(def.speedAura)}% speed for your workplaces within ${def.radius} tiles while staffed. Not paddies or tea. Shrines and temples do not stack.`;
}

function opens(id: BuildingTypeId): string {
  const def = named(id);
  const tier = def.unlocksTier || 1;
  return `Opens tier ${'I'.repeat(tier)} (${TIER_NAMES[tier]}). +${def.popCap} population limit.`;
}

const holds = (id: BuildingTypeId): string =>
  `Holds ${named(id).garrison} soldiers.`;

const gatherRadius = (id: BuildingTypeId): number =>
  named(id).recipes[0]!.gather!.radius;

/** What a recipe takes, and how long: 'tea ×1, 30 s'. */
const takes = (recipe: RecipeDef): string =>
  `${goodsWords(recipe.inputs)}, ${seconds(recipe.ticks)} s`;

/** A recipe as one line: 'log ×2 → charcoal ×1, ash ×1, 30 s.' */
const recipeWords = (recipe: RecipeDef): string =>
  `${goodsWords(recipe.inputs)} → ${goodsWords(recipe.outputs)}, ${seconds(recipe.ticks)} s.`;

/** A building's only recipe, as one line. */
const recipeOf = (id: BuildingTypeId): string =>
  recipeWords(named(id).recipes[0]!);

/** What a smithy takes for a tool and for a matchlock. */
function smithyWords(): string {
  const {recipes} = named(B.smithy);
  const tool = recipes[0]!;
  const gun = recipes.find(r => (r.outputs[Good.matchlock] ?? 0) > 0)!;
  return `Tool, spear or armour: ${takes(tool)}. Matchlock (tier ${'I'.repeat(gun.tier ?? 1)}): ${takes(gun)}. Set how many of each to keep.`;
}

/** The fishery's speed in winter, as a share of the rest of the year's. */
function winterPace(id: BuildingTypeId): number {
  const {ticks, winterTicks = ticks} = named(id).recipes[0]!;
  return ticks / winterTicks;
}

const BUILDING_WORDS: Readonly<Record<BuildingTypeId, () => string>> = {
  [B.headquarters]: () =>
    `Your main store. New carriers cost ${RECRUIT_RICE} rice each. Soldiers are armed here.`,
  [B.woodcutter]: () =>
    `Fells trees within ${gatherRadius(B.woodcutter)} tiles for logs.`,
  [B.charcoalKiln]: () =>
    `${recipeOf(B.charcoalKiln)} Ash fertilises rice paddies.`,
  [B.quarry]: () =>
    `Digs stone from rock and sulfur from vents within ${gatherRadius(B.quarry)} tiles, sharing its trips as you set: one each to start.`,
  [B.ricePaddy]: () =>
    `${PADDY_LOADS} rice and ${PADDY_LOADS} straw a year. Planted in spring, reaped in autumn.`,
  [B.fishery]: () =>
    `Catches fish within ${gatherRadius(B.fishery)} tiles. ${percent(winterPace(B.fishery))}% speed in winter.`,
  [B.market]: () =>
    `Sells and buys goods for coin, one trade every ${seconds(SALE_TICKS)} s. A sale lowers that good’s price for a while; a purchase raises it.`,
  [B.shrine]: () => aura(B.shrine),
  [B.watchtower]: () =>
    `${holds(B.watchtower)} Bows are kept inside: when enemy soldiers come within ${TOWER_ALARM_RADIUS} tiles, the nearest workers within as many tiles drop their work and run in to fill its places (not builders, carriers, nor anyone carrying a load), and everyone inside but a musketeer shoots at enemy soldiers within ${TOWER_BOW_RANGE} tiles. Sees far. Upgrades to a fort.`,
  [B.fort]: () => `${holds(B.fort)} ${opens(B.fort)}`,
  [B.forester]: () =>
    `Plants 1 tree every ${seconds(FORESTER_PLANT_TICKS)} s within ${named(B.forester).radius} tiles. Ready to fell after ${seconds(TREE_MATURE_TICKS) / 60} minutes.`,
  [B.ironSandPit]: () => 'Digs iron sand from the ground it stands on.',
  [B.tatara]: () => recipeOf(B.tatara),
  [B.smithy]: smithyWords,
  [B.granary]: () => 'Stores rice and fish. Food does not spoil here.',
  [B.sakeBrewery]: () =>
    `${recipeOf(B.sakeBrewery)} Sake brought to a garrison raises a soldier’s rank, but not while rice is owed.`,
  [B.stable]: () =>
    `${recipeOf(B.stable)} It keeps ${PACK_HORSES_PER_STABLE} pack horses at work (carry ${unitDef(U.packHorse).carry}), replacing any that die. The rest go to samurai.`,
  [B.scribeHouse]: () =>
    `Surveys each paddy within ${named(B.scribeHouse).radius} tiles once: +${percent(SURVEY_YIELD - 1)}% crop.`,
  [B.temple]: () => aura(B.temple),
  [B.castle]: () =>
    `${holds(B.castle)} Carriers appear and soldiers are armed here. ${opens(B.castle)} Heals and repairs only while it has rice.`,
  [B.swordsmith]: () => `${recipeOf(B.swordsmith)} A sword arms a samurai.`,
  [B.powderMill]: () =>
    `${recipeOf(B.powderMill)} A harbour buys the saltpetre; a quarry digs sulfur at a vent.`,
  [B.harbour]: () =>
    `Buys saltpetre for ${SALTPETRE_PRICE} coin each (less under free markets), with coin carriers bring, until you hold ${SALTPETRE_PER_POWDER_MILL} for each powder mill at work. Boats also carry goods between your harbours.`,
  [B.teaPlantation]: () =>
    `${TEA_PER_YEAR} tea a year, picked in spring and summer.`,
  [B.teaHouse]: () =>
    `Ceremony: ${takes(named(B.teaHouse).recipes[0]!)}. +${PRESTIGE_PER_CEREMONY} prestige, and +1 rank for a samurai of rank ${CEREMONY_MIN_RANK}–${CEREMONY_MAX_RANK - 1} in the nearest garrison that has one, unless rice is owed.`,
  [B.castleTown]: () =>
    `+${CASTLE_TOWN_COIN_PER_MINUTE} coin a minute while a merchant works. Your markets within ${named(B.castleTown).radius} tiles sell for +${percent(CASTLE_TOWN_SALE_BONUS)}%. Towns do not stack. +${named(B.castleTown).popCap} population limit.`,
};

export function buildingWords(type: BuildingTypeId): string {
  return BUILDING_WORDS[type]();
}

/** The same in a line or two, without figures: what the build fan's head
 * has room for (BuildFan.tsx). The figures are in `buildingWords`. */
const BUILDING_BRIEF: Readonly<Record<BuildingTypeId, string>> = {
  [B.headquarters]: 'Your main store. Soldiers are armed here.',
  [B.woodcutter]: 'Fells trees nearby for logs.',
  [B.charcoalKiln]: 'Burns logs to charcoal. Its ash fertilises rice paddies.',
  [B.quarry]: 'Digs stone from rock and sulfur from vents nearby.',
  [B.ricePaddy]: 'Rice and straw, planted in spring and reaped in autumn.',
  [B.fishery]: 'Catches fish nearby. Slower in winter.',
  [B.market]: 'Sells and buys goods for coin.',
  [B.shrine]: 'Your workplaces nearby work faster.',
  [B.watchtower]: 'Holds a few soldiers and sees far. Upgrades to a fort.',
  [B.fort]: 'Holds more soldiers. Opens the Domain tier.',
  [B.forester]: 'Plants trees nearby for the woodcutters.',
  [B.ironSandPit]: 'Digs iron sand from the ground it stands on.',
  [B.tatara]: 'Smelts iron sand with charcoal into pig iron and steel.',
  [B.smithy]: 'Forges tools, spears, armour and matchlocks from pig iron.',
  [B.granary]: 'Stores rice and fish. Food does not spoil here.',
  [B.sakeBrewery]: 'Brews sake from rice. Sake raises a soldier’s rank.',
  [B.stable]: 'Breeds horses from straw, for carrying and for samurai.',
  [B.scribeHouse]: 'Surveys each paddy nearby once, for a larger crop.',
  [B.temple]: 'Your workplaces work faster still, and farther off.',
  [B.castle]: 'Holds the most soldiers and arms them. Opens the Province tier.',
  [B.swordsmith]: 'Forges swords from steel. A sword arms a samurai.',
  [B.powderMill]: 'Makes gunpowder from charcoal, sulfur and saltpetre.',
  [B.harbour]: 'Buys saltpetre. Boats carry goods between your harbours.',
  [B.teaPlantation]: 'Tea, picked in spring and summer.',
  [B.teaHouse]: 'Holds tea ceremonies, for prestige.',
  [B.castleTown]: 'Earns coin. Your markets nearby sell for more.',
};

export function buildingBrief(type: BuildingTypeId): string {
  return BUILDING_BRIEF[type];
}

/** Who works there and with what, so that a missing tool is no surprise. */
export function workerWords(def: BuildingDef): string {
  if (def.workers === 0) return 'Needs no worker.';
  const trade = professionDef(def.worker);
  const who =
    def.workers > 1
      ? `${def.workers} × ${trade.name.toLowerCase()}`
      : trade.name.toLowerCase();
  const tool = trade.tool ? ` + ${goodDef(trade.tool).name.toLowerCase()}` : '';
  return `Worker: ${who}${tool}.`;
}

/** The same, and what the worker eats. */
function postWords(def: BuildingDef): string {
  const {heavy} = professionDef(def.worker);
  const food =
    def.workers > 0 && heavy
      ? ` Eats 1 rice or fish per ${HEAVY_CYCLES_PER_FOOD} jobs.`
      : '';
  return workerWords(def) + food;
}

/**
 * A building in the build menu, in full: what it does, what it takes, and why
 * it is locked. `shortcut` is its keys, if it has any.
 */
export function buildingTip(
  def: BuildingDef,
  lock: string | null,
  shortcut?: string,
): TipContent {
  const lines = [
    buildingWords(def.id),
    `Cost: ${goodsWords(def.cost) || 'nothing'}`,
    `${siteWords(def)} · ${def.size} × ${def.size} tiles`,
    postWords(def),
  ];
  return {text: lines.join('\n'), title: def.name, shortcut, note: lock};
}

const TAB_WORDS: Readonly<Record<BuildMenuTab, string>> = {
  [Tab.food]: 'Rice, fish, food storage and sake.',
  [Tab.materials]: 'Wood, stone, charcoal, iron and what the smiths make.',
  [Tab.logistics]: 'Markets, stables, harbours and towns.',
  [Tab.military]: 'Buildings that hold soldiers, and the powder mill.',
  [Tab.culture]: 'Shrines, temples, scribes and tea.',
};

/** What a tab holds. Where a mission leaves some of it out, it names what
 * is left and says why the rest is missing; where it leaves it all out, it
 * says so. */
export function tabTip(
  tab: BuildMenuTab,
  mission?: number,
): {text: string; note?: string} {
  const listed = menuBuildings(tab, mission);
  if (listed.length === menuBuildings(tab).length) {
    return {text: TAB_WORDS[tab]};
  }
  if (listed.length === 0) return {text: TAB_WORDS[tab], note: NOT_IN_MISSION};
  return {
    text: `${listed.map(d => d.name).join(', ')}.`,
    note: 'Only this mission’s buildings are listed',
  };
}

/** What the build chord waits for next, as a screen reader is told it; the
 * eye sees the letters light up. Nothing while no chord is under way, so
 * that a reader without a keyboard is not told of keys. */
export function chordWords(chord: BuildChord | null): string {
  if (!chord) return '';
  return chord.tab === null
    ? 'Now a category’s letter. Esc cancels.'
    : `Now a letter in ${buildTab(chord.tab).name}. Esc goes back.`;
}

const UPGRADE_WORDS: Readonly<Record<UpgradeId, () => string>> = {
  [Upgrade.fort]: () => `Becomes a fort. ${BUILDING_WORDS[B.fort]()}`,
  [Upgrade.castle]: () => `Becomes a castle. ${BUILDING_WORDS[B.castle]()}`,
  [Upgrade.irrigationWeir]: () =>
    `+${percent(IRRIGATION_YIELD - 1)}% crop. A typhoon takes ${percent(TYPHOON_LOSS_IRRIGATED)}% instead of ${percent(TYPHOON_LOSS)}%.`,
  [Upgrade.fertilising]: () =>
    `+${percent(FERTILISING_YIELD - 1)}% crop. Uses ${FERTILISING_ASH_PER_YEAR} ash a year, delivered before autumn.`,
  [Upgrade.foldedSteel]: () =>
    `New samurai start at rank ${FOLDED_STEEL_START_RANK}. Applies to all your swordsmiths.`,
  [Upgrade.stoneWalls]: () =>
    `+${percent(STONE_WALLS_HP - 1)}% health for your soldiers within ${SIEGE_RADIUS} tiles of this castle.`,
  [Upgrade.volleyDrill]: () =>
    `Your musketeers reload in ${seconds(VOLLEY_RELOAD_DRILLED_TICKS)} s instead of ${seconds(VOLLEY_RELOAD_TICKS)} s. One castle only.`,
};

/** The panel's line under a castle with stone walls. */
export const STONE_WALLS_NOTE = `Stone walls: +${percent(STONE_WALLS_HP - 1)}% health for your soldiers within ${SIEGE_RADIUS} tiles.`;

export function upgradeWords(id: UpgradeId): string {
  return UPGRADE_WORDS[id]();
}

export function upgradeTip(id: UpgradeId, lock: string | null): TipContent {
  const def = upgradeDef(id);
  return {
    text: `${upgradeWords(id)}\nCost: ${goodsWords(def.cost)}`,
    title: def.name,
    note: lock,
  };
}

const UNIT_WORDS: Readonly<Record<UnitTypeId, string>> = {
  [U.settler]: 'Carries goods. Takes up trades and arms as needed.',
  [U.worker]: 'A carrier who took up a trade.',
  [U.packHorse]: `Carries up to ${unitDef(U.packHorse).carry} goods, led by a carrier. Waits when no carrier is free.`,
  [U.boat]: `Carries up to ${unitDef(U.boat).carry} goods between your harbours. Takes no orders; cannot be harmed.`,
  [U.ashigaru]: `Spearmen: ${SPEAR_VS_MOUNTED}× damage to mounted enemies. Can set a spear wall.`,
  [U.musketeer]: `Gunners, weak hand to hand. Fire by themselves; each shot uses 1 of the ${MUSKET_AMMO} gunpowder they carry, filled beside or inside your headquarters or a garrisoned building that has some.`,
  [U.samurai]: 'Mounted swordsmen: fast and strong. Charge by themselves.',
};

export function unitWords(kind: UnitTypeId): string {
  return UNIT_WORDS[kind];
}

/** The order to arm one more soldier of a kind, and why it cannot be given
 * now. */
export function armTip(kind: UnitTypeId, note: string | null): TipContent {
  const def = unitDef(kind);
  return {
    text: `${unitWords(kind)}\nArms a carrier with: ${goodsWords(def.equipment ?? {})}`,
    title: `Arm one more ${def.name.toLowerCase()}`,
    note,
  };
}

/** The abilities, as the command card explains them. */
export const SPEAR_WALL_WORDS = `Brace: less damage taken, ${SPEAR_WALL_COUNTER}× first blow on a charging enemy. Use again, or move, to end it.`;
export const VOLLEY_WORDS = `Fire at a spot. Those over ${VOLLEY_RANGE} tiles away walk up first. Each shot uses 1 gunpowder and hits ${percent(VOLLEY_HIT_CHANCE)}% of the time (${percent(VOLLEY_HIT_CHANCE_RAIN)}% in rain). Musketeers also fire by themselves.`;
export const CHARGE_WORDS = `${CHARGE_SPEED}× speed for ${seconds(CHARGE_TICKS)} s and ${1 + CHARGE_DAMAGE_BONUS}× first blow. Ready again after ${seconds(CHARGE_COOLDOWN_TICKS)} s. Samurai also charge by themselves, unless holding or near a spear wall.`;

export const WATCH_AS_WORDS =
  'See the match as this player did: their stores, people and view.';
export const REPLAY_FOG_WORDS =
  'Hide what this player could not see. Off shows the whole map.';

export const ATTACK_MOVE_WORDS =
  'Then click a spot to walk there, fighting on the way, or an enemy to attack it.';
export const MOVE_WORDS = 'Then click a spot to walk there without fighting.';
export const PATROL_WORDS =
  'Then click the far end to walk back and forth, fighting on the way.';
export const RAID_WORDS = `Then click a rival's rice paddy or store in sight: soldiers take up to ${RAID_CARRY} bags each of the rice reaped or stored there and carry them home, walking slowly and not fighting while laden.`;
export const HOLD_WORDS = 'Stay put and fight only what comes within reach.';
export const STOP_WORDS = 'Stop walking and forget queued orders.';
export const SEND_OUT_WORDS =
  'Order every soldier out of all your buildings, and select them as they come out at the doors. They stay out until sent back in.';

const SEASON_WORDS: Readonly<Record<SeasonId, string>> = {
  [Season.spring]: 'Farmers plant the paddies.',
  [Season.summer]: 'The rice grows. Rain days and typhoons come.',
  [Season.autumn]: 'Farmers reap the rice.',
  [Season.winter]: `Carriers and construction at ${percent(WINTER_WORK_SPEED)}% speed. Unreaped rice is lost.`,
};

export function seasonWords(season: SeasonId): string {
  return SEASON_WORDS[season];
}

export const RAIN_WORDS = `Musket shots hit ${percent(VOLLEY_HIT_CHANCE_RAIN)}% of the time.`;
export const TYPHOON_WORDS = `Takes ${percent(TYPHOON_LOSS)}% of each growing crop it hits (${percent(TYPHOON_LOSS_IRRIGATED)}% with an irrigation weir). The minimap shows where.`;
export const PEOPLE_WORDS = `Your people, soldiers included, and the limit. It starts at ${BASE_POPULATION_CAP}; forts, castles and castle towns raise it.`;
export const TIER_WORDS =
  'What you can build. A fort opens tier II and the policies; a castle opens tier III.';

export const WORK_AREA_RATE_WORDS =
  'Average output. Areas farther out mean longer trips.';
/** The quarry's two shares, set with a plus and a minus on each side. */
export const QUARRY_MIX_WORDS =
  'How the quarry shares its trips. Stone 1 and sulfur 3 is one trip to the rock for three to the vent. A zero is never that one.';

export const WORK_AREA_HOME_WORDS = 'Centre the work area on the building.';
export const WORK_AREA_FAR_WORDS = `The limit: ${WORK_AREA_REACH} tiles from the building.`;

/** What to do about a building's status, under its few words. */
const STATUS_ADVICE: Readonly<Record<BuildingStatus, string>> = {
  [Status.ok]: 'Nothing is holding it up.',
  [Status.noWorker]: 'Waits for a free carrier to work here.',
  [Status.noTool]: 'Its worker’s tool is not in store. A smithy makes tools.',
  [Status.noMaterials]: 'Waits for carriers to bring its materials.',
  [Status.noInput]: 'Waits for carriers to bring what it uses.',
  [Status.noFood]: 'Heavy work: needs rice or fish brought here.',
  [Status.outputFull]: 'Goods are piled at its door. Waits for carriers.',
  [Status.noResource]: 'Nothing left within reach.',
  [Status.unreachable]: 'No path from your stores to its door.',
  [Status.paused]: 'Paused. Resume to start it again.',
};

export function statusWords(b: BuildingSnap): string {
  const status = b.paused ? Status.paused : b.status;
  const built = b.state === BuildingState.built;
  if (!built && status === Status.noWorker) {
    return 'Waits for a builder.';
  }
  if (!built && status === Status.noTool) {
    return 'Needs a hammer. None in store.';
  }
  if (
    built &&
    status === Status.noResource &&
    buildingDef(b.type).movableArea
  ) {
    return b.type === B.forester
      ? 'No room for another tree in its work area. Move the area.'
      : 'Nothing left to gather in its work area. Move the area.';
  }
  if (built && status === Status.noInput && b.type === B.market) {
    if (b.missing === Good.coin) {
      return 'No coin to buy with. Sell goods to earn some.';
    }
    return b.sales.length === 0
      ? 'Choose goods to sell or buy below.'
      : 'Waits for carriers to bring goods to sell.';
  }
  if (built && status === Status.ok && b.type === B.smithy) {
    return b.progress01 > 0
      ? 'Nothing is holding it up.'
      : 'Forges when a tool is needed or stock falls below the list.';
  }
  return STATUS_ADVICE[status];
}

const every = (kind: UnitTypeId): string => {
  const minutes = seconds(unitDef(kind).stipendTicks) / 60;
  return `1 rice every ${minutes === 1 ? 'minute' : `${minutes} minutes`}`;
};

/** The two policies, option by option, as the sheet and the building panel
 * put them. */
export const POLICY_EFFECTS: Readonly<Record<PolicyId, readonly string[]>> = {
  [Policy.guilds]: [
    'Selling does not lower prices.',
    `Sake, swords and tea sell for +${percent(GUILD_CRAFTED_BONUS)}%.`,
  ],
  [Policy.freeMarkets]: [
    `Markets pay +${percent(FREE_MARKET_PRICE_BONUS)}%. Selling still lowers prices.`,
    `Shrines and temples give ${percent(FREE_MARKET_AURA_FACTOR)}% of their speed bonus.`,
    `Harbours pay ${percent(FREE_MARKET_SALTPETRE_DISCOUNT)}% less for saltpetre.`,
  ],
  [Policy.warriorFarmers]: [
    'Ashigaru and musketeers cost no rice.',
    `Each ashigaru in a watchtower, fort or castle: +${percent(FARMER_PADDY_BONUS)}% crop for paddies planted within ${reachWords()} tiles, up to +${percent(FARMER_PADDY_BONUS_CAP)}%.`,
    'In autumn, half of each garrison’s ashigaru (rounded down) leave for the harvest until winter.',
    `At most ${FARMER_SAMURAI_CAP} samurai.`,
    'No castle towns.',
  ],
  [Policy.warriorClass]: [
    `Ashigaru and musketeers cost ${every(U.ashigaru)} each.`,
    'Garrisons stay full all year.',
    'No samurai limit.',
    'Castle towns allowed.',
  ],
};

/** The towers' reaches, smallest first: '6, 9 or 12'. */
function reachWords(): string {
  const reaches = [B.watchtower, B.fort, B.castle].map(
    id => FARMER_PADDY_REACH[id] ?? 0,
  );
  return `${reaches.slice(0, -1).join(', ')} or ${reaches.at(-1)}`;
}

export const POLICY_TERMS: Readonly<Record<PolicyId, string>> = {
  [Policy.guilds]: 'za',
  [Policy.freeMarkets]: 'rakuichi',
  [Policy.warriorFarmers]: '',
  [Policy.warriorClass]: 'heinō bunri',
};

export const POLICIES_WORDS =
  'Two permanent choices, from tier II. What they do, and what every player chose.';
export const POLICIES_LOCKED_WORDS = 'Opens at tier II: build a fort.';
export const POLICY_FOR_GOOD = 'Permanent for the whole match.';
export const CHOOSE_POLICY_WORDS = `You confirm next. ${POLICY_FOR_GOOD}`;
export const UNPAID_WORDS = `While rice is owed, your soldiers deal ${percent(UNPAID_DAMAGE_PENALTY)}% less damage, do not heal and gain no ranks.`;
// A mission's camp pays none: it has no stores (payStipends, sim/systems/policies.ts).
export const STIPEND_WORDS = `Each samurai costs ${every(U.samurai)} under either army policy; a mission's camp, with no stores, pays none. Unpaid rice stays owed. ${UNPAID_WORDS}`;

/** The top bar's rice figure. */
export function riceWords(owed: number): string {
  const words =
    'Rice in store and free to use. Pays for new carriers and stipends.';
  return owed > 0
    ? `${words}\nOwed to soldiers: ${owed} rice. ${UNPAID_WORDS}`
    : words;
}

export const SAMURAI_CAP_WORDS = `Warrior-farmers have at most ${FARMER_SAMURAI_CAP} samurai`;

export function awayWords(n: number): string {
  return `${n} away at the harvest until winter`;
}

export function paddyBonusWords(bonus: number): string {
  return `Garrisons nearby: +${percent(bonus)}% on a crop planted now.`;
}

export function castleTownReachWords(markets: number): string {
  return `${markets} of your markets within ${named(B.castleTown).radius} tiles sell for +${percent(CASTLE_TOWN_SALE_BONUS)}% while it works.`;
}

export const TOWN_SALES_WORDS = `Castle town nearby: +${percent(CASTLE_TOWN_SALE_BONUS)}%.`;

/** Said of a good that is set to be traded and may not be for now. */
export const TRADE_PAUSED_WORDS =
  'Not traded until then. Your setting is kept.';

export const VASSAL_WORDS = `A vassal only defends its own town, sends its lord ${TRIBUTE_PERCENT}% of its rice harvest and counts as defeated.`;
export const ACCEPT_WORDS = 'Take it as your vassal. Permanent.';
export const REFUSE_WORDS = 'Turn it down. It may offer again later.';

export const SUPPLY_FIRST_WORDS = 'Supply this site before others.';
export const PAUSE_WORDS = 'Stop work. The worker and tool go back to store.';
export const RESUME_WORDS = 'Start work again. A carrier brings the tool.';
export const DEMOLISH_WORDS = `Tear it down. ${percent(DEMOLISH_REFUND)}% of each material, rounded down, comes back. Goods in it or at its door are lost.`;

const TERRAIN_WORDS: Readonly<Record<TerrainId, string>> = {
  [Terrain.flat]: 'Level ground, where most buildings can stand.',
  [Terrain.wetFlat]: 'Level wet ground: rice paddies must stand on it.',
  [Terrain.hillside]:
    'Slow to walk. Most buildings fit where it is level enough.',
  [Terrain.mountain]:
    'Steep and slow to walk. Only iron-sand pits are built on it.',
  [Terrain.forest]: 'Slow to walk. Cannot be built on.',
  [Terrain.water]: 'Fresh water. Nobody can walk across it.',
};

const NODE_WORDS: Readonly<Record<NodeId, string>> = {
  [Node.none]: 'Remove trees, rocks and other resources.',
  [Node.tree]: 'Scatter trees for woodcutters to fell.',
  [Node.sapling]: 'Scatter young trees that grow.',
  [Node.rock]: 'Scatter rock for quarries to dig stone from.',
  [Node.sulfurVent]: 'Scatter vents for quarries to dig sulfur from.',
  [Node.ironSand]: 'Scatter iron sand, where iron-sand pits stand.',
  [Node.fish]: 'Scatter fishing grounds on water.',
};

export function editorToolWords(tool: EditorTool): string {
  if (tool.kind === 'terrain') {
    return tool.sea
      ? 'Salt water, where harbours may stand.'
      : TERRAIN_WORDS[tool.terrain];
  }
  if (tool.kind === 'node') return NODE_WORDS[tool.node];
  if (tool.kind === 'height') {
    return tool.dir > 0
      ? 'Raise the ground under the brush.'
      : 'Lower the ground under the brush.';
  }
  if (tool.kind === 'level') {
    return 'Flatten land to the height where the stroke began.';
  }
  if (tool.kind === 'noise') return 'Make the ground under the brush uneven.';
  return 'Drag a headquarters to move where that player starts.';
}
