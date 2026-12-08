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
  FORESTER_PLANT_TICKS,
  TREE_MATURE_TICKS,
  type BuildingDef,
} from '../sim/defs/buildings';
import {
  CHARGE_COOLDOWN_TICKS,
  CHARGE_TICKS,
  FOLDED_STEEL_START_RANK,
  MUSKET_AMMO,
  SIEGE_RADIUS,
  SPEAR_VS_MOUNTED,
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
  SALTPETRE_PRICE,
} from '../sim/defs/market';
import {
  FARMER_PADDY_BONUS,
  FARMER_PADDY_BONUS_CAP,
  FARMER_PADDY_REACH,
  FARMER_SAMURAI_CAP,
  FREE_MARKET_AURA_FACTOR,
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
import {saltpetreTenths} from '../sim/systems/harbour';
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

/** The prestige figure in the top bar. */
export function prestigeWords(conquestOnly: boolean): string {
  const earned = `Earned by each castle you hold (+${PRESTIGE_PER_CASTLE_MINUTE} a minute), each samurai who reaches rank ${PRESTIGE_SAMURAI_RANK} (+${PRESTIGE_PER_RANK4_SAMURAI}) and each tea ceremony (+${PRESTIGE_PER_CEREMONY}).`;
  return conquestOnly
    ? `${earned}\nThis match is conquest only: prestige cannot win it.`
    : `${earned}\nThe first to reach ${PRESTIGE_GOAL_WORDS} starts a ${COUNTDOWN_MINUTES}-minute countdown, and wins if they still lead and hold a castle when it ends.`;
}

export const COUNTDOWN_WORDS = `To stop it, pass this player’s prestige or leave them without a castle before the time is up.`;
export const SURRENDER_WORDS = 'Give up the match. You are asked first.';
export const SURRENDER_CONFIRM_WORDS =
  'You are out of the match for good: your people and buildings are gone.';
export const KEEP_PLAYING_WORDS = 'Close this and play on.';
export const BEGIN_WORDS = 'Start the clock.';
export const BRIEFING_WORDS = 'Why you are here and what is asked of you.';
export const CLOSE_BRIEFING_WORDS = 'Close this and play on.';
export const NEXT_MISSION_WORDS = 'Go on to the next mission of the campaign.';
export const RETRY_MISSION_WORDS = 'Play this mission again from the start.';
export const LOCKED_MISSION_WORDS = 'Win the mission before it to open it.';
export const TO_MENU_WORDS = 'Leave for the start menu.';
export const WATCH_REPLAY_WORDS = 'Watch this match again from the start.';
export const REPLAY_WAITS = 'A replay is ready once the match is decided';
export const STANDSTILL = 'It is over: the game stands still';
export const LOOK_WORDS = 'Close this and look over the whole map.';
export const STATISTICS_END_WORDS =
  'Your goods over the whole match, and how the towns compare.';
export const RESULT_BACK_WORDS = 'Return to the result.';
export const TOTAL_GOODS_WORDS =
  'Everything your town made in the match, rice included.';
export const TOTAL_RICE_WORDS = 'All the rice your farms brought in.';
export const TOTAL_PEOPLE_WORDS =
  'The most people you had at once, soldiers among them.';
export const TOTAL_KILLED_WORDS = 'Enemy soldiers your side brought down.';
export const TOTAL_LOST_WORDS =
  'Your soldiers who fell in battle. Those still standing when a town gives up or falls are not counted.';
export const TOTAL_ARMY_WORDS =
  'Your strongest, in fresh ashigaru, of the figures taken during the match.';

/** A pile of goods as words: 'log ×2, stone ×1'. */
export function goodsWords(pile: GoodAmounts): string {
  return goodEntries(pile)
    .map(([good, n]) => `${goodDef(good).name.toLowerCase()} ×${n}`)
    .join(', ');
}

function aura(id: BuildingTypeId): string {
  const def = named(id);
  return `While it is staffed, your workplaces within ${def.radius} tiles work ${percent(def.speedAura)}% faster; paddies and tea plantations keep the year’s pace. Shrine and temple bonuses do not add up.`;
}

function opens(id: BuildingTypeId): string {
  const def = named(id);
  const tier = def.unlocksTier || 1;
  return `Opens tier ${'I'.repeat(tier)} (${TIER_NAMES[tier]}) and adds ${def.popCap} to the population limit.`;
}

const holds = (id: BuildingTypeId): string =>
  `Holds ${named(id).garrison} soldiers.`;

const gatherRadius = (id: BuildingTypeId): number =>
  named(id).recipes[0]!.gather!.radius;

const BUILDING_WORDS: Readonly<Record<BuildingTypeId, () => string>> = {
  [B.headquarters]: () =>
    `Your main store. New settlers appear here for ${RECRUIT_RICE} rice each, and soldiers are armed here.`,
  [B.woodcutter]: () =>
    `Fells trees within ${gatherRadius(B.woodcutter)} tiles for logs.`,
  [B.charcoalKiln]: () =>
    'Burns 2 logs into 1 charcoal and 1 ash. Ash fertilises rice paddies.',
  [B.quarry]: () =>
    `Digs stone from rock within ${gatherRadius(B.quarry)} tiles. With no rock to work, it digs sulfur from a vent.`,
  [B.ricePaddy]: () =>
    `Planted in spring and reaped in autumn: ${PADDY_LOADS} rice and ${PADDY_LOADS} straw a year. A typhoon can take part of the crop.`,
  [B.fishery]: () =>
    `Catches fish within ${gatherRadius(B.fishery)} tiles. Half as fast in winter.`,
  [B.market]: () =>
    `Sells the goods you choose for coin and buys others with it, one trade every ${seconds(SALE_TICKS)} s: whatever your tier would let you make. Each sale lowers that good’s price for a while, and each purchase raises it.`,
  [B.shrine]: () => aura(B.shrine),
  [B.watchtower]: () =>
    `${holds(B.watchtower)} Sees further than most buildings, and can be upgraded to a fort.`,
  [B.fort]: () => `${holds(B.fort)} ${opens(B.fort)}`,
  [B.forester]: () =>
    `Plants a tree within ${named(B.forester).radius} tiles, at most one every ${seconds(FORESTER_PLANT_TICKS)} s. It can be felled after ${seconds(TREE_MATURE_TICKS) / 60} minutes.`,
  [B.ironSandPit]: () => 'Digs iron sand from the ground it stands on.',
  [B.tatara]: () =>
    'Smelts 2 iron sand and 2 charcoal into 2 pig iron and 1 steel.',
  [B.smithy]: () =>
    'Turns 1 pig iron and 1 charcoal into a tool, spear or armour; at tier III also matchlocks. You set how many of each to keep in store.',
  [B.granary]: () => 'A store for rice and fish. Food does not spoil in it.',
  [B.sakeBrewery]: () =>
    'Brews 2 rice into 1 sake. Sake brought to a garrison raises a soldier’s rank.',
  [B.stable]: () =>
    `Raises horses from straw, 4 for each. Its first ${PACK_HORSES_PER_STABLE} are pack horses: a carrier leads each on foot, with up to ${unitDef(U.packHorse).carry} goods of any kinds on its back. With no carrier free they stand at the stable. Later horses are for samurai.`,
  [B.scribeHouse]: () =>
    `The scribe surveys each paddy within ${named(B.scribeHouse).radius} tiles once. Surveyed paddies yield ${percent(SURVEY_YIELD - 1)}% more.`,
  [B.temple]: () => aura(B.temple),
  [B.castle]: () =>
    `${holds(B.castle)} Settlers appear here and soldiers are armed here. ${opens(B.castle)} It heals and repairs only while it has rice.`,
  [B.swordsmith]: () =>
    'Forges a sword for a samurai from 1 steel and 1 charcoal.',
  [B.powderMill]: () =>
    'Makes 2 gunpowder from 1 saltpetre, 1 sulfur and 1 charcoal. A harbour imports the saltpetre; a quarry digs the sulfur at a vent with no rock in reach.',
  [B.harbour]: () =>
    `Imports saltpetre for ${SALTPETRE_PRICE} coin each (${saltpetreTenths(Policy.freeMarkets) / 10} under free markets), while your powder mills are short of it: its boat sails out to fetch each one. With another harbour, boats also take goods between them when that is quicker than walking.`,
  [B.teaPlantation]: () =>
    `Picked in spring and in summer: ${TEA_PER_YEAR} tea a year.`,
  [B.teaHouse]: () =>
    `Each ceremony uses 1 tea and earns ${PRESTIGE_PER_CEREMONY} prestige. It also raises a samurai at rank 2 or 3, in the nearest garrison that has one, by a rank.`,
  [B.castleTown]: () =>
    `While a merchant is at work it earns ${CASTLE_TOWN_COIN_PER_MINUTE} coin a minute, and your markets within ${named(B.castleTown).radius} tiles sell for ${percent(CASTLE_TOWN_SALE_BONUS)}% more. Two towns do not add up. Adds ${named(B.castleTown).popCap} to the population limit.`,
};

export function buildingWords(type: BuildingTypeId): string {
  return BUILDING_WORDS[type]();
}

/** What a post asks for, so that a missing tool is no surprise. */
function postWords(def: BuildingDef): string {
  if (def.workers === 0) return 'Needs no worker.';
  const trade = professionDef(def.worker);
  const who =
    def.workers > 1
      ? `${def.workers} × ${trade.name.toLowerCase()}`
      : trade.name.toLowerCase();
  const tool = trade.tool
    ? `, with one ${goodDef(trade.tool).name.toLowerCase()} from your stores`
    : '';
  const food = trade.heavy
    ? ` Heavy work: 1 rice or fish every ${HEAVY_CYCLES_PER_FOOD} cycles.`
    : '';
  return `Worker: ${who}${tool}.${food}`;
}

/**
 * A card in the build menu: what the building does, what it takes, and why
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
    `Crops planted with it yield ${percent(IRRIGATION_YIELD - 1)}% more, and a typhoon takes ${percent(TYPHOON_LOSS_IRRIGATED)}% instead of ${percent(TYPHOON_LOSS)}%.`,
  [Upgrade.fertilising]: () =>
    `Crops yield ${percent(FERTILISING_YIELD - 1)}% more for ${FERTILISING_ASH_PER_YEAR} ash a year. Carriers bring the ash ahead, and it is used when the crop ripens in autumn. With less there, that year gets no bonus.`,
  [Upgrade.foldedSteel]: () =>
    `Bought once, it goes into all your swordsmiths, and any you build later. Your new samurai start at rank ${FOLDED_STEEL_START_RANK}, even with swords forged earlier; those already armed do not change. It is lost only with your last swordsmith that has it.`,
  [Upgrade.stoneWalls]: () =>
    `Your soldiers within ${SIEGE_RADIUS} tiles of this castle’s walls have ${percent(STONE_WALLS_HP - 1)}% more health: each blow takes less of it. The garrison has it when it comes out; soldiers inside cannot be struck. It ends if the castle falls.`,
  [Upgrade.volleyDrill]: () =>
    `All your musketeers reload in ${seconds(VOLLEY_RELOAD_DRILLED_TICKS)} s instead of ${seconds(VOLLEY_RELOAD_TICKS)} s. One castle only.`,
};

/** The panel's line under a castle with stone walls. */
export const STONE_WALLS_NOTE = `Stone walls: your soldiers within ${SIEGE_RADIUS} tiles have ${percent(STONE_WALLS_HP - 1)}% more health.`;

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
  [U.settler]: 'Carries goods, and takes up trades and arms as needed.',
  [U.worker]: 'A settler who has taken up a trade.',
  [U.packHorse]: `Led on foot by a carrier, it takes up to ${unitDef(U.packHorse).carry} goods at once, of any kinds together, to one door or several. It walks at its leader's pace, and stands when nobody is free to lead it.`,
  [U.boat]: `Takes up to ${unitDef(U.boat).carry} goods between your harbours. It takes no orders and cannot be harmed.`,
  [U.ashigaru]: `Spearmen: ${SPEAR_VS_MOUNTED}× damage to mounted enemies. Can set a spear wall.`,
  [U.musketeer]: `Gunners, weak hand to hand. They fire by themselves, and each shot uses one of the ${MUSKET_AMMO} gunpowder they carry.`,
  [U.samurai]: 'Mounted swordsmen: fast and strong. They charge by themselves.',
};

export function unitWords(kind: UnitTypeId): string {
  return UNIT_WORDS[kind];
}

/** The order to arm one more soldier of a kind, and why it cannot be given
 * now. */
export function armTip(kind: UnitTypeId, note: string | null): TipContent {
  const def = unitDef(kind);
  return {
    text: `${unitWords(kind)}\nA free settler is armed here with: ${goodsWords(def.equipment ?? {})}`,
    title: `Arm one more ${def.name.toLowerCase()}`,
    note,
  };
}

/** The abilities, as the command card explains them. */
export const SPEAR_WALL_WORDS =
  'Brace where they stand: less damage taken, and a trebled first blow on a charging enemy. Again, or a move order, ends it.';
export const VOLLEY_WORDS = `Loaded musketeers fire by themselves at enemy soldiers in range. To fire at a spot, use this: those more than ${VOLLEY_RANGE} tiles off walk up first. Each shot spends one gunpowder and hits ${percent(VOLLEY_HIT_CHANCE)}% of the time, ${percent(VOLLEY_HIT_CHANCE_RAIN)}% in rain.`;
export const CHARGE_WORDS = `Double speed for ${seconds(CHARGE_TICKS)} s and a doubled first blow. Ready again after ${seconds(CHARGE_COOLDOWN_TICKS)} s. Samurai also charge by themselves at enemy soldiers, unless a spear wall is near or they hold.`;

export const WATCH_AS_WORDS =
  'See the match as this player did: their stores, their people and what they could see.';
export const REPLAY_FOG_WORDS =
  'Hide what this player could not see. Off shows the whole map.';

export const ATTACK_MOVE_WORDS =
  'Then click a spot to walk there, fighting enemies on the way, or an enemy to attack it. Only soldiers fight.';
export const MOVE_WORDS =
  'Then click a spot to walk there past everything, without stopping to fight.';
export const PATROL_WORDS =
  'Then click the far end: they walk back and forth, fighting enemies on the way.';
export const HOLD_WORDS =
  'Soldiers stay where they are and fight only what comes within reach.';
export const STOP_WORDS = 'Stop walking and forget queued orders.';

const SEASON_WORDS: Readonly<Record<SeasonId, string>> = {
  [Season.spring]: 'Farmers plant the paddies.',
  [Season.summer]: 'The rice grows. Rain days and typhoons come.',
  [Season.autumn]: 'Farmers reap the rice.',
  [Season.winter]: `Carriers and building go at ${percent(WINTER_WORK_SPEED)}% speed. Rice not reaped is lost.`,
};

export function seasonWords(season: SeasonId): string {
  return SEASON_WORDS[season];
}

export const RAIN_WORDS = 'Musket shots mostly miss.';
export const TYPHOON_WORDS = `As it arrives it takes ${percent(TYPHOON_LOSS)}% of each growing crop under it, ${percent(TYPHOON_LOSS_IRRIGATED)}% with an irrigation weir. The minimap shows where.`;
export const PEOPLE_WORDS = `Your people and their limit. Soldiers count. The limit starts at ${BASE_POPULATION_CAP}; forts, castles and castle towns raise it. No new settlers come at the limit.`;
export const TIER_WORDS =
  'What you can build. A finished fort opens tier II and the two policies, a castle tier III.';

export const WORK_AREA_RATE_WORDS =
  'On average over what lies in the area, with carriers keeping up. Past the building’s own reach, every tile adds the walk there and back to each trip.';
export const WORK_AREA_HOME_WORDS =
  'Centre the work area on the building again.';
export const WORK_AREA_FAR_WORDS = `As far as it goes: ${WORK_AREA_REACH} tiles from the building.`;

/** What to do about a building's status, under its few words. */
const STATUS_ADVICE: Readonly<Record<BuildingStatus, string>> = {
  [Status.ok]: 'Nothing is holding it up.',
  [Status.noWorker]: 'No settler has taken the post yet.',
  [Status.noTool]:
    'None of the tool its worker needs is in your stores. A smithy forges tools.',
  [Status.noMaterials]: 'Carriers have yet to bring all its materials.',
  [Status.noInput]: 'Carriers have yet to bring what its next cycle takes.',
  [Status.noFood]: 'Heavy work needs rice or fish brought here.',
  [Status.outputFull]:
    'Goods are piled at its door. It waits for carriers to take them.',
  [Status.noResource]: 'Nothing is left within its reach.',
  [Status.unreachable]: 'There is no way from your stores to its door.',
  [Status.paused]: 'You paused it. Resume to start it again.',
};

export function statusWords(b: BuildingSnap): string {
  const status = b.paused ? Status.paused : b.status;
  const built = b.state === BuildingState.built;
  if (!built && status === Status.noWorker) {
    return 'No builder has taken it on yet.';
  }
  if (!built && status === Status.noTool) {
    return 'A builder needs a hammer, and none is in your stores.';
  }
  if (
    built &&
    status === Status.noResource &&
    buildingDef(b.type).movableArea
  ) {
    return b.type === B.forester
      ? 'There is no room for another tree in its work area. The area can be moved.'
      : 'Nothing is left in its work area that can be got at. The area can be moved.';
  }
  if (built && status === Status.noInput && b.type === B.market) {
    if (b.missing === Good.coin) {
      return 'It has not the coin for its next purchase. Carriers bring it from your stores; selling earns it.';
    }
    return b.sales.length === 0
      ? 'Switch on the goods it may sell, or set what it should buy, below.'
      : 'None of the goods it sells has been brought yet.';
  }
  if (built && status === Status.ok && b.type === B.smithy) {
    return b.progress01 > 0
      ? 'Nothing is holding it up.'
      : 'It forges when a tool is waited for or your stores are short of the list below.';
  }
  return STATUS_ADVICE[status];
}

const every = (kind: UnitTypeId): string =>
  `1 rice every ${seconds(unitDef(kind).stipendTicks) / 60} minutes`;

/** The two policies, option by option, as the sheet and the building panel
 * put them. */
export const POLICY_EFFECTS: Readonly<Record<PolicyId, readonly string[]>> = {
  [Policy.guilds]: [
    'Selling a good no longer lowers its price.',
    `Sake, swords and tea sell for ${percent(GUILD_CRAFTED_BONUS)}% more.`,
  ],
  [Policy.freeMarkets]: [
    `Markets are paid ${percent(FREE_MARKET_PRICE_BONUS)}% more. Each sale still lowers that good’s price.`,
    `Temples resent you: your shrines and temples give ${percent(FREE_MARKET_AURA_FACTOR)}% of their speed bonus.`,
  ],
  [Policy.warriorFarmers]: [
    'Ashigaru and musketeers take no rice.',
    `Each ashigaru in a watchtower, fort or castle adds ${percent(FARMER_PADDY_BONUS)}% to the crop of paddies planted within ${reachWords()} tiles of it, up to ${percent(FARMER_PADDY_BONUS_CAP)}%.`,
    'In autumn half the ashigaru in each building, rounded down, leave for the harvest until winter.',
    `At most ${FARMER_SAMURAI_CAP} samurai.`,
    'No castle towns.',
  ],
  [Policy.warriorClass]: [
    `Each ashigaru and musketeer takes ${every(U.ashigaru)}.`,
    'Garrisons stay full all year.',
    'As many samurai as you can arm.',
    'You may build castle towns.',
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
  'Two choices, each made once and for good, from tier II. See what they do, and what every player has chosen.';
export const POLICIES_LOCKED_WORDS = 'Opens at tier II: build a fort first.';
export const POLICY_FOR_GOOD =
  'A choice is for the whole match. Nothing undoes it.';
export const CHOOSE_POLICY_WORDS = `You will be asked once more. ${POLICY_FOR_GOOD}`;
export const UNPAID_WORDS = `While any is owed, all your soldiers deal ${percent(UNPAID_DAMAGE_PENALTY)}% less damage, do not heal and gain no ranks.`;
export const STIPEND_WORDS = `Under either army policy each samurai takes ${every(U.samurai)}. Stipends come out of your stores; what cannot be paid stays owed, and is taken as soon as there is rice. ${UNPAID_WORDS}`;

/** The top bar's rice figure. */
export function riceWords(owed: number): string {
  const words =
    'The rice in your stores that is free to use: not yet promised to a carrier. New settlers and soldiers’ stipends cost rice.';
  return owed > 0
    ? `${words}\nYour soldiers are owed ${owed} rice. ${UNPAID_WORDS}`
    : words;
}

export const SAMURAI_CAP_WORDS = `Warrior-farmers have at most ${FARMER_SAMURAI_CAP} samurai`;

export function awayWords(n: number): string {
  return `${n} away at the harvest until winter`;
}

export function paddyBonusWords(bonus: number): string {
  return `Garrisons nearby: a crop planted now is ${percent(bonus)}% bigger.`;
}

export function castleTownReachWords(markets: number): string {
  return `${markets} of your markets within ${named(B.castleTown).radius} tiles sell for ${percent(CASTLE_TOWN_SALE_BONUS)}% more while it is at work.`;
}

export const TOWN_SALES_WORDS = `A castle town nearby: ${percent(CASTLE_TOWN_SALE_BONUS)}% more.`;

/** Said of a good that is set to be traded and may not be for now. */
export const TRADE_PAUSED_WORDS =
  'Nothing is traded until then; your setting is kept.';

export const VASSAL_WORDS = `A vassal only defends its own town. It sends its lord ${TRIBUTE_PERCENT}% of its rice harvest and counts as defeated.`;
export const ACCEPT_WORDS = 'Take it as your vassal. Nothing undoes this.';
export const REFUSE_WORDS = 'Turn the offer down. It may offer again later.';

export const SUPPLY_FIRST_WORDS =
  'Bring materials here before those of other sites.';
export const PAUSE_WORDS =
  'Stop work here until you resume. The worker leaves and takes the tool back to a store, so both can be used elsewhere. A paused garrison takes in no soldiers by itself.';
export const RESUME_WORDS =
  'Start work here again. A settler brings a tool and takes up the post.';
export const DEMOLISH_WORDS = `Pull it down, for good. ${percent(DEMOLISH_REFUND)}% of each material built into it, rounded down, goes back into your stores. Goods in it or at its door are lost.`;

const TERRAIN_WORDS: Readonly<Record<TerrainId, string>> = {
  [Terrain.flat]: 'Level ground, where most buildings can stand.',
  [Terrain.wetFlat]: 'Level wet ground: rice paddies must stand on it.',
  [Terrain.hillside]:
    'Slower to walk. Most buildings may stand on it if it is level enough.',
  [Terrain.mountain]:
    'Steep and slow to walk. Nothing is built on it but a pit on iron sand.',
  [Terrain.forest]: 'Slower to walk, and cannot be built on.',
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
    return 'Flatten land to the height where the stroke began, so that buildings can stand on it.';
  }
  if (tool.kind === 'noise') return 'Make the ground under the brush uneven.';
  return 'Drag a headquarters to move where that seat starts.';
}
