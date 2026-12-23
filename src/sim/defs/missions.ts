/**
 * The campaign. A mission is a pinned recipe (seed, seats, an authored map
 * and a checklist of objectives) that createWorldAsync builds a world from,
 * and the world remembers its mission through saves. The sim judges the
 * checklist (systems/objectives.ts) and the screen reads the same table.
 */
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as D from '../ids/difficultyEnum.ts';
import * as G from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import type {
  BuildingTypeId,
  DifficultyId,
  GoodId,
  PlayerKind as Kind,
  TierId,
  UnitTypeId,
} from '../ids/types.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import type {MapFile} from '../mapFile.ts';
import type {AiProfile} from './ai.ts';
import {buildingDef} from './buildings.ts';
import {CROW_DEFS} from './crow.ts';
import {difficultyDef} from './difficulty.ts';
import {RECRUIT_RICE, RECRUIT_TICKS, SPOIL_TICKS} from './economy.ts';
import {goodDef, goodEntries, type GoodAmounts} from './goods.ts';
import {SALE_TICKS} from './market.ts';
import {
  PRESTIGE_PER_CASTLE_MINUTE,
  PRESTIGE_PER_CEREMONY,
  PRESTIGE_PER_RANK4_SAMURAI,
  PRESTIGE_SAMURAI_RANK,
} from './prestige.ts';
import {SEASON_TICKS, SEASONS_PER_YEAR, YEAR_TICKS} from './seasons.ts';
import {TICKS_PER_SECOND} from './time.ts';
import {upgradeDef} from './upgrades.ts';

/* The words' numbers, from the tables, so that tuning keeps them true. */
const secondsOf = (ticks: number): number => ticks / TICKS_PER_SECOND;
const minutesOf = (ticks: number): number => secondsOf(ticks) / 60;
/** 'log ×3, stone ×5, pig iron ×2', as the build menu writes a cost. */
const pile = (goods: GoodAmounts): string =>
  goodEntries(goods)
    .map(([good, n]) => `${goodDef(good).name.toLowerCase()} ×${n}`)
    .join(', ');
const recipe = (building: BuildingTypeId): Readonly<GoodAmounts> =>
  buildingDef(building).recipes[0]!.inputs;
const kilnLogs = recipe(B.charcoalKiln)[G.log];
const kilnCharcoal = buildingDef(B.charcoalKiln).recipes[0]!.outputs[
  G.charcoal
];

/** The seat the player has in every mission. */
export const MISSION_SEAT = 0;

/**
 * What one objective asks of the player's seat. Each is read off the world as
 * it stands (or off the running totals the history keeps), so the only state
 * a mission adds is which objectives have been met: a met one stays met.
 */
export type ObjectiveGoal = (
  | /** Finished buildings of a type, standing now. */ {
      kind: 'buildings';
      building: BuildingTypeId;
      count: number;
    }
  /** In the headquarters' and the granaries' stores now. */
  | {kind: 'stored'; good: GoodId; count: number}
  /** Produced, or used up, since the mission began. */
  | {kind: 'made'; good: GoodId; count: number}
  | {kind: 'used'; good: GoodId; count: number}
  | {kind: 'population'; count: number}
  /** Soldiers alive, of one type or of any. */
  | {kind: 'soldiers'; count: number; unit?: UnitTypeId}
  | {kind: 'tier'; tier: TierId}
  /** Both permanent policies chosen. */
  | {kind: 'policies'}
  | {kind: 'prestige'; count: number}
  /** Every other seat out of the running. */
  | {kind: 'rivalsBeaten'}
  /** The mission has gone on until this tick, with the player still in
   * it. */
  | {kind: 'survive'; until: number}
  /** Soldiers of the player's alive and outside within `radius` tiles of a
   * spot, counted like a building's from the player's start. */
  | {kind: 'gathered'; dx: number; dy: number; radius: number; count: number}
  /** A seat has sworn itself the player's vassal. */
  | {kind: 'vassal'; seat: number}
  /** A seat has no soldier left alive. */
  | {kind: 'armyGone'; seat: number}
) & {
  /** It cannot be met before this tick. */
  notBefore?: number;
  /** It cannot be met before the objective at this place in the list. */
  after?: number;
};

/** What loses a mission the moment it holds, however the checklist
 * stands. A player with no headquarters and no castle left has lost
 * without one. */
export type FailRule =
  /** Fewer of the player's soldiers alive than this. */
  | {kind: 'soldiersBelow'; count: number}
  /** A seat's stores hold this much of a good: what its raids have brought
   * home, where it has no other way to come by it (systems/plunder.ts). */
  | {kind: 'seatStores'; seat: number; good: GoodId; count: number}
  /** A seat the player was to spare is out of the match. */
  | {kind: 'seatFell'; seat: number};

export interface MissionFail {
  /** One line, as the briefing lists it. */
  label: string;
  rule: FailRule;
}

/** Soldiers and settlers by kind, for a muster. */
export interface Band {
  settlers?: number;
  ashigaru?: number;
  musketeers?: number;
  samurai?: number;
}

/** People who walk onto the map: a seat's, at a spot counted from the
 * player's start. */
export interface Arrival extends Band {
  seat: number;
  dx: number;
  dy: number;
}

/**
 * Something a mission makes happen at a tick. The sim does it
 * (systems/scenario.ts) and tells the player's screen the line of the story
 * that goes with it (ui/story has the words, by the mission's key).
 */
export interface ScriptStep {
  at: number;
  arrive?: Arrival;
  /**
   * A levy on the player's stores: taken if it is all there. If it is not,
   * nothing is taken and `orElse` comes for it.
   */
  levy?: {good: GoodId; count: number; orElse: Arrival; lineElse?: number};
  /** A line of the story, told as it happens. */
  line?: number;
}

export interface MissionObjective {
  /** One line of the checklist. */
  label: string;
  /** One line of advice, shown under it until it is met. */
  advice?: string;
  goal: ObjectiveGoal;
}

/** A building that stands finished when the mission opens, by its top-left
 * tile counted from that of the player's headquarters. */
export interface PrebuiltBuilding {
  type: BuildingTypeId;
  dx: number;
  dy: number;
  /** The side its door is on; south where not said. */
  facing?: 0 | 1 | 2 | 3;
  /** What a store has on its shelves. */
  stock?: Readonly<GoodAmounts>;
  /** Soldiers inside it as the mission opens. */
  garrison?: Band;
}

/** How the player's opening differs from any match's. What is not named
 * stays as defs/economy.ts has it. */
export interface MissionSetup extends Band {
  /** The whole of the headquarters' opening stock. */
  stock?: Readonly<GoodAmounts>;
  buildings?: readonly PrebuiltBuilding[];
  /** No headquarters: a band in the open, with what it carries, and at
   * most a store to bring what it takes home to. Conquest cannot put such a
   * seat out (systems/conquest.ts). */
  camp?: true;
}

/** Who gives a computer seat its orders: the computer player
 * (sim/ai/brain.ts), or a war band that only marches on its prey
 * (sim/ai/hunter.ts). */
export type SeatBrain = 'computer' | 'hunter';

export interface MissionSeat {
  kind: Kind;
  /** What the seat is called in the mission's story, for the screen. */
  name?: string;
  difficulty?: DifficultyId;
  /** The computer player, where not said. */
  brain?: SeatBrain;
  /** Where the computer player differs from its difficulty's own. */
  profile?: Partial<AiProfile>;
  /** The seats a hunter marches on: each of its soldiers on whichever is
   * nearest to him. The player's, where not said. */
  prey?: readonly number[];
  /** A hunter that comes for its prey's rice and nothing else: it raids
   * the paddies and stores that have any (systems/plunder.ts), for as long
   * as any has. */
  loots?: boolean;
}

/** The campaign a mission belongs to. */
export type CampaignKey = 'lessons' | 'crow';

export interface MissionDef {
  /** Stable word for the ?mission= URL parameter and the saved progress. */
  key: string;
  name: string;
  /** One line about it, for the campaign menu. */
  tagline: string;
  /** What the player reads before the clock starts. */
  briefing: string;
  /** The lessons, where not said. */
  campaign?: CampaignKey;
  seed: number;
  players: MissionSeat[];
  /** The map's start each seat opens at, where the map's own order is not
   * the mission's. */
  starts?: readonly number[];
  /** The tick the clock opens at: the season the mission begins in. */
  startTick?: number;
  /** Prestige cannot win the match (WorldConfig.conquestOnly). */
  conquestOnly?: boolean;
  /** The buildings the mission is about: no seat may place another, nor
   * upgrade one into another. Whatever stands at the start is among them,
   * and a later mission keeps all of an earlier one's. */
  allows: readonly BuildingTypeId[];
  /** The mission teaches the two permanent policies: in any other, no seat
   * may choose one. */
  policies?: true;
  /** The player's seat only: the others open as in any match, or as
   * `rivals` has them. */
  setup?: MissionSetup;
  /** The other seats' openings, by seat. */
  rivals?: Readonly<Record<number, MissionSetup>>;
  /** Pairs of seats that do each other no harm (systems/peace.ts). */
  truces?: readonly (readonly [number, number])[];
  /** Nobody strikes anybody who cannot fight (systems/peace.ts): the
   * mission is about raids, and a raid is for rice. */
  sparesCivilians?: true;
  script?: readonly ScriptStep[];
  fails?: readonly MissionFail[];
  /** Loads the authored map, as its own chunk. */
  loadMap: () => Promise<MapFile>;
  /** All of them, met at one time or another, win the mission. With none,
   * the match is decided as any other is. */
  objectives: readonly MissionObjective[];
}

/** The map file of a mission (tools/campaign/makeMaps.ts makes them). */
type MapModule = Promise<{default: MapFile}>;

async function mapOf(module: MapModule): Promise<MapFile> {
  return (await module).default;
}

/* What each mission lets a seat build: the one before it, and what it
 * teaches. */
const VALLEY_ALLOWS: readonly BuildingTypeId[] = [
  B.woodcutter,
  B.charcoalKiln,
  B.quarry,
];
const LEAN_ALLOWS: readonly BuildingTypeId[] = [
  ...VALLEY_ALLOWS,
  B.ricePaddy,
  B.fishery,
  B.watchtower,
  B.fort,
  // What the fort's tier II offers a town short of rice.
  B.granary,
];
const IRON_ALLOWS: readonly BuildingTypeId[] = [
  ...LEAN_ALLOWS,
  B.forester,
  B.ironSandPit,
  B.tatara,
  B.smithy,
];
/** It teaches fighting, with what the player has already learnt to build. */
const HARVEST_ALLOWS: readonly BuildingTypeId[] = IRON_ALLOWS;
/** A market to feel the trade policy by, and a shrine, which is what free
 * markets cost. */
const PROVINCE_ALLOWS: readonly BuildingTypeId[] = [
  ...HARVEST_ALLOWS,
  B.market,
  B.shrine,
];
/** The last mission has the whole game. */
const ROAD_ALLOWS: readonly BuildingTypeId[] = [
  ...PROVINCE_ALLOWS,
  B.sakeBrewery,
  B.stable,
  B.scribeHouse,
  B.temple,
  B.castle,
  B.swordsmith,
  B.powderMill,
  B.harbour,
  B.teaPlantation,
  B.teaHouse,
  B.castleTown,
];

const VALLEY: MissionDef = {
  key: 'valley',
  name: 'The Mountain Valley',
  tagline: 'Build a town in the hills: wood, stone and charcoal.',
  briefing:
    'Build a town in the hills. Carriers move every good by hand. Goal: logs into charcoal.',
  seed: 1,
  players: [{kind: PlayerKind.human}],
  allows: VALLEY_ALLOWS,
  loadMap: () => mapOf(import('./maps/valley.ts')),
  objectives: [
    {
      label: 'Build two woodcutters',
      advice: 'Under Materials and iron. Place them near trees.',
      goal: {kind: 'buildings', building: B.woodcutter, count: 2},
    },
    {
      label: 'Build a quarry',
      advice:
        'It must stand by rock. There is rock south of your headquarters.',
      goal: {kind: 'buildings', building: B.quarry, count: 1},
    },
    {
      label: 'Build a charcoal kiln',
      advice: `${kilnLogs} logs → ${kilnCharcoal} charcoal. Place it near the woodcutters.`,
      goal: {kind: 'buildings', building: B.charcoalKiln, count: 1},
    },
    {
      label: 'Have 8 charcoal in store',
      advice:
        'Unused charcoal goes to the headquarters. A second kiln is faster if the woodcutters keep up.',
      goal: {kind: 'stored', good: G.charcoal, count: 8},
    },
  ],
};

const LEAN: MissionDef = {
  key: 'lean',
  name: 'The Lean Years',
  tagline: 'Grow rice and keep some through a winter.',
  briefing: `Grow enough rice to last a year. A year is ${SEASONS_PER_YEAR} seasons of ${minutesOf(SEASON_TICKS)} minutes. Paddies are planted in spring and reaped in autumn. Each new carrier costs ${RECRUIT_RICE} rice.`,
  seed: 2,
  players: [{kind: PlayerKind.human}],
  allows: LEAN_ALLOWS,
  loadMap: () => mapOf(import('./maps/lean.ts')),
  objectives: [
    {
      label: 'Build three rice paddies',
      advice:
        'Under Food, on wet flat land. A paddy not planted by the end of spring waits a year.',
      goal: {kind: 'buildings', building: B.ricePaddy, count: 3},
    },
    {
      label: 'Build a fishery',
      advice:
        'By water, with fish in reach. Fish feeds heavy workers and saves rice.',
      goal: {kind: 'buildings', building: B.fishery, count: 1},
    },
    {
      label: 'Harvest 24 rice',
      advice: `It all comes in autumn. Rice left at a door spoils after ${minutesOf(SPOIL_TICKS)} minutes: keep carriers free.`,
      goal: {kind: 'made', good: G.rice, count: 24},
    },
    {
      label: 'Build a fort',
      advice: 'Under Military, or upgrade a watchtower.',
      goal: {kind: 'buildings', building: B.fort, count: 1},
    },
    {
      label: 'Grow to 32 people',
      advice: `The headquarters takes in 1 carrier every ${secondsOf(RECRUIT_TICKS)} s while it has rice and room. A fort adds ${buildingDef(B.fort).popCap} places.`,
      goal: {kind: 'population', count: 32},
    },
    {
      label: 'Reach the second spring with 15 rice in store',
      advice: 'Checked from the start of year 2.',
      goal: {kind: 'stored', good: G.rice, count: 15, notBefore: YEAR_TICKS},
    },
  ],
};

const IRON: MissionDef = {
  key: 'iron',
  name: 'Iron from the River Sand',
  tagline: 'Smelt iron, forge spears and arm your people.',
  briefing:
    'Your village and fort already stand. Iron sand lies on the outcrop to the west.\n' +
    'A pit digs the sand. A tatara smelts it with charcoal into pig iron and steel. A smithy forges pig iron into tools and spears.',
  seed: 3,
  players: [{kind: PlayerKind.human}],
  allows: IRON_ALLOWS,
  setup: {
    settlers: 25,
    stock: {
      [G.log]: 40,
      [G.stone]: 30,
      [G.rice]: 30,
      [G.fish]: 10,
      [G.axe]: 3,
      [G.pick]: 2,
      [G.sickle]: 3,
      [G.net]: 1,
      [G.shovel]: 3,
      [G.hammer]: 4,
    },
    buildings: [
      {type: B.fort, dx: -2, dy: -4},
      {type: B.woodcutter, dx: 5, dy: -5},
      {type: B.woodcutter, dx: 7, dy: -4},
      {type: B.woodcutter, dx: 3, dy: -6},
      {type: B.quarry, dx: 12, dy: 1},
      {type: B.ricePaddy, dx: -7, dy: 7},
      {type: B.ricePaddy, dx: -3, dy: 10},
      {type: B.ricePaddy, dx: 0, dy: 11},
      {type: B.fishery, dx: -4, dy: 13},
    ],
  },
  loadMap: () => mapOf(import('./maps/iron.ts')),
  objectives: [
    {
      label: 'Build an iron-sand pit',
      advice:
        'On the western outcrop. Foresters and two kilns keep the charcoal coming.',
      goal: {kind: 'buildings', building: B.ironSandPit, count: 1},
    },
    {
      label: 'Build a tatara furnace',
      advice: `It uses ${pile(recipe(B.tatara))}.`,
      goal: {kind: 'buildings', building: B.tatara, count: 1},
    },
    {
      label: 'Build a smithy',
      advice:
        'Its smith needs a hammer. Its panel sets how many of each thing to keep.',
      goal: {kind: 'buildings', building: B.smithy, count: 1},
    },
    {
      label: 'Forge 6 spears',
      advice:
        'Keep more spears on the smithy’s panel. Tools someone waits for come first.',
      goal: {kind: 'made', good: G.spear, count: 6},
    },
    {
      label: 'Have 12 ashigaru',
      advice:
        'Order them at the headquarters: a carrier and a spear each. Those in the fort count.',
      goal: {kind: 'soldiers', count: 12, unit: U.ashigaru},
    },
  ],
};

const HARVEST: MissionDef = {
  key: 'harvest',
  name: 'Spears at Harvest',
  tagline: 'A rival builds across the mountain. Defeat them.',
  briefing: `A rival is building a town across the mountain. It won’t attack for ${minutesOf(difficultyDef(D.easy).earliestAttackTick)} minutes. A player who loses their headquarters and every castle is out.`,
  seed: 4,
  players: [
    {kind: PlayerKind.human},
    {kind: PlayerKind.ai, difficulty: D.easy},
  ],
  conquestOnly: true,
  allows: HARVEST_ALLOWS,
  setup: {
    settlers: 28,
    stock: {
      [G.log]: 40,
      [G.stone]: 30,
      [G.rice]: 40,
      [G.fish]: 15,
      [G.axe]: 3,
      [G.pick]: 2,
      [G.sickle]: 3,
      [G.net]: 2,
      [G.shovel]: 3,
      [G.hammer]: 4,
      [G.spear]: 3,
    },
    buildings: [
      {type: B.fort, dx: -2, dy: -4},
      {type: B.woodcutter, dx: -5, dy: 7},
      {type: B.woodcutter, dx: -6, dy: 5},
      {type: B.woodcutter, dx: -8, dy: 4},
      {type: B.quarry, dx: 1, dy: 14},
      {type: B.ricePaddy, dx: 9, dy: -4},
      {type: B.ricePaddy, dx: 7, dy: -7},
      {type: B.ricePaddy, dx: 4, dy: -9},
      {type: B.fishery, dx: 10, dy: -7},
      {type: B.charcoalKiln, dx: 1, dy: -4},
      {type: B.charcoalKiln, dx: 4, dy: -3},
      {type: B.forester, dx: -4, dy: 5},
      {type: B.forester, dx: -4, dy: 3},
      {type: B.ironSandPit, dx: -13, dy: -2},
      {type: B.tatara, dx: 5, dy: 3},
      {type: B.smithy, dx: -4, dy: 1},
    ],
  },
  loadMap: () => mapOf(import('./maps/harvest.ts')),
  objectives: [
    {
      label: 'Have 12 ashigaru',
      advice:
        'Keep spears on the smithy’s list and order ashigaru at the headquarters.',
      goal: {kind: 'soldiers', count: 12, unit: U.ashigaru},
    },
    {
      label: 'Build a watchtower',
      advice:
        'Where an attack would come. Idle soldiers go into towers and forts to heal; only musketeers fight from inside.',
      goal: {kind: 'buildings', building: B.watchtower, count: 1},
    },
    {
      label: 'Defeat your rival',
      advice:
        'Select your fort to send soldiers out. Bring enough to take their headquarters.',
      goal: {kind: 'rivalsBeaten'},
    },
  ],
};

const PROVINCE: MissionDef = {
  key: 'province',
  name: 'The House Laws',
  tagline: 'Choose your trade and army policies.',
  briefing:
    'Choose your trade and army policies (Policies, top bar). Both are permanent. Then sell at a market, keep an army, and have rice in store by winter.',
  seed: 6,
  players: [{kind: PlayerKind.human}],
  allows: PROVINCE_ALLOWS,
  policies: true,
  setup: {
    settlers: 28,
    stock: {
      [G.log]: 40,
      [G.stone]: 30,
      [G.rice]: 30,
      [G.fish]: 15,
      [G.axe]: 3,
      [G.pick]: 2,
      [G.sickle]: 3,
      [G.net]: 1,
      [G.shovel]: 3,
      [G.hammer]: 4,
      // No smithy here and no soldiers at the start: enough for the 10.
      [G.spear]: 11,
    },
    buildings: [
      {type: B.fort, dx: 0, dy: -3},
      {type: B.woodcutter, dx: 5, dy: -3},
      {type: B.woodcutter, dx: 7, dy: -5},
      {type: B.woodcutter, dx: 5, dy: 12},
      {type: B.quarry, dx: 11, dy: 1},
      // Close enough to the fort for a garrison to raise their crops.
      {type: B.ricePaddy, dx: -4, dy: 3, facing: 2},
      {type: B.ricePaddy, dx: -3, dy: 6, facing: 2},
      {type: B.ricePaddy, dx: -7, dy: 1, facing: 3},
      {type: B.fishery, dx: -8, dy: 8},
    ],
  },
  loadMap: () => mapOf(import('./maps/province.ts')),
  objectives: [
    {
      label: 'Choose both policies',
      goal: {kind: 'policies'},
    },
    {
      label: 'Build a market',
      advice:
        'Under Trade and logistics. On its panel, turn on goods to sell: logs and stone to start.',
      goal: {kind: 'buildings', building: B.market, count: 1},
    },
    {
      label: 'Earn 15 coin',
      advice: `A market sells 1 good every ${secondsOf(SALE_TICKS)} s. Sell several kinds to keep prices up.`,
      goal: {kind: 'made', good: G.coin, count: 15},
    },
    {
      label: 'Have 10 ashigaru',
      advice: 'Order them at the headquarters.',
      goal: {kind: 'soldiers', count: 10, unit: U.ashigaru},
    },
    {
      label: 'Reach winter with 20 rice in store',
      advice: 'Checked from the start of winter.',
      goal: {
        kind: 'stored',
        good: G.rice,
        count: 20,
        notBefore: 3 * SEASON_TICKS,
      },
    },
  ],
};

const ROAD: MissionDef = {
  key: 'road',
  name: 'The Road to Kyoto',
  tagline: 'Build a castle and earn prestige against a rival.',
  briefing: `Build a castle to open tier III. Earn prestige: ${PRESTIGE_PER_CASTLE_MINUTE} a minute per castle, ${PRESTIGE_PER_CEREMONY} per tea ceremony. A rival is building too.`,
  seed: 5,
  players: [
    {kind: PlayerKind.human},
    {kind: PlayerKind.ai, difficulty: D.normal},
  ],
  allows: ROAD_ALLOWS,
  policies: true,
  setup: {
    settlers: 30,
    stock: {
      [G.log]: 50,
      [G.stone]: 40,
      [G.rice]: 40,
      [G.fish]: 15,
      [G.axe]: 3,
      [G.pick]: 2,
      [G.sickle]: 6,
      [G.net]: 2,
      [G.shovel]: 3,
      [G.hammer]: 4,
      [G.spear]: 3,
    },
    buildings: [
      {type: B.fort, dx: -2, dy: -4},
      {type: B.woodcutter, dx: 6, dy: -5},
      {type: B.woodcutter, dx: 8, dy: -4},
      {type: B.woodcutter, dx: 5, dy: -7},
      {type: B.quarry, dx: 13, dy: 1},
      {type: B.ricePaddy, dx: -4, dy: 9},
      {type: B.ricePaddy, dx: -7, dy: 7},
      {type: B.ricePaddy, dx: -9, dy: 4},
      {type: B.fishery, dx: -6, dy: 10},
      {type: B.charcoalKiln, dx: 1, dy: -4},
      {type: B.charcoalKiln, dx: 4, dy: -3},
      {type: B.forester, dx: 6, dy: -3},
      {type: B.forester, dx: 4, dy: -5},
      {type: B.ironSandPit, dx: -5, dy: -13},
      {type: B.tatara, dx: -4, dy: 3},
      {type: B.smithy, dx: -4, dy: 1},
      {type: B.ricePaddy, dx: -4, dy: 12},
    ],
  },
  loadMap: () => mapOf(import('./maps/road.ts')),
  objectives: [
    {
      label: 'Hold a castle',
      advice: `Upgrade your fort: ${pile(upgradeDef(Upgrade.castle).cost)}.`,
      goal: {kind: 'buildings', building: B.castle, count: 1},
    },
    {
      label: 'Choose both policies',
      advice: 'The Policies button on the top bar shows what each does.',
      goal: {kind: 'policies'},
    },
    {
      label: 'Hold a tea ceremony',
      advice:
        'A tea plantation on a hillside grows tea. The tea house costs coin; a market earns it.',
      goal: {kind: 'used', good: G.tea, count: 1},
    },
    {
      label: 'Reach 60 prestige',
      advice: `A samurai reaching rank ${PRESTIGE_SAMURAI_RANK} also earns ${PRESTIGE_PER_RANK4_SAMURAI}.`,
      goal: {kind: 'prestige', count: 60},
    },
  ],
};

/** The lessons: each teaches a part of the game. */
export const LESSON_DEFS: readonly MissionDef[] = [
  VALLEY,
  LEAN,
  IRON,
  HARVEST,
  PROVINCE,
  ROAD,
];

/** Indexed by mission id: a campaign's missions follow one another, and a
 * new campaign goes at the end, so that an id in a save or a replay keeps
 * its mission. */
export const MISSION_DEFS: readonly MissionDef[] = [
  ...LESSON_DEFS,
  ...CROW_DEFS,
];

export interface CampaignDef {
  key: CampaignKey;
  name: string;
  /** One line about it, for the menu. */
  about: string;
}

/** In the menu's order. */
export const CAMPAIGN_DEFS: readonly CampaignDef[] = [
  {
    key: 'crow',
    name: 'The Crow’s Harvest',
    about: 'A story in five chapters. A rice thief learns what rice costs.',
  },
  {
    key: 'lessons',
    name: 'The Lessons',
    about: 'Six missions that teach the game, a part at a time.',
  },
];

export function campaignOf(def: MissionDef): CampaignKey {
  return def.campaign ?? 'lessons';
}

/** A campaign's missions with their ids, in its order. */
export function campaignMissions(
  key: CampaignKey,
): {id: number; def: MissionDef}[] {
  return MISSION_DEFS.map((def, id) => ({id, def})).filter(
    m => campaignOf(m.def) === key,
  );
}

/** A mission's place in its campaign, from 1, and how many the campaign
 * has. */
export function chapterOf(id: number): {chapter: number; of: number} {
  const def = missionDef(id);
  if (!def) return {chapter: 0, of: 0};
  const all = campaignMissions(campaignOf(def));
  return {chapter: all.findIndex(m => m.id === id) + 1, of: all.length};
}

/** The mission that follows this one in its campaign, if one does. */
export function nextMissionId(id: number): number | undefined {
  const def = missionDef(id);
  const next = missionDef(id + 1);
  return def && next && campaignOf(next) === campaignOf(def)
    ? id + 1
    : undefined;
}

export function missionDef(id: number): MissionDef | undefined {
  return MISSION_DEFS[id];
}

/** The world a mission is played in (create.ts, `WorldConfig`): the mission
 * is the whole recipe. */
export function missionConfig(id: number) {
  const def = missionDef(id);
  if (!def) throw new Error(`no mission ${id}`);
  return {
    seed: def.seed,
    players: def.players.map(p => ({...p})),
    mission: id,
    ...(def.conquestOnly ? {conquestOnly: true} : {}),
  };
}

/** Whether the mission lets a seat have a building of this type built. A
 * match that is no mission allows every one. */
export function missionAllows(
  missionId: number,
  building: BuildingTypeId,
): boolean {
  return missionDef(missionId)?.allows.includes(building) ?? true;
}

/** Whether a seat may choose policies. A match that is no mission lets
 * it. */
export function missionAllowsPolicies(missionId: number): boolean {
  const def = missionDef(missionId);
  return !def || def.policies === true;
}

/** Whether the mission opens this seat as a band with no headquarters. */
export function isCamp(missionId: number, seat: number): boolean {
  const def = missionDef(missionId);
  const setup = seat === MISSION_SEAT ? def?.setup : def?.rivals?.[seat];
  return setup?.camp === true;
}

export function parseMissionId(raw: unknown): number | undefined {
  const at = MISSION_DEFS.findIndex(d => d.key === raw);
  return at < 0 ? undefined : at;
}
