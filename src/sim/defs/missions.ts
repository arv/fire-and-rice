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
import type {MapFile} from '../mapFile.ts';
import type {GoodAmounts} from './goods.ts';
import {SEASON_TICKS, YEAR_TICKS} from './seasons.ts';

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
) & {
  /** It cannot be met before this tick. */
  notBefore?: number;
};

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
}

/** How the player's opening differs from any match's. What is not named
 * stays as defs/economy.ts has it. */
export interface MissionSetup {
  settlers?: number;
  ashigaru?: number;
  /** The whole of the headquarters' opening stock. */
  stock?: Readonly<GoodAmounts>;
  buildings?: readonly PrebuiltBuilding[];
}

export interface MissionDef {
  /** Stable word for the ?mission= URL parameter and the saved progress. */
  key: string;
  name: string;
  /** One line about it, for the campaign menu. */
  tagline: string;
  /** What the player reads before the clock starts. */
  briefing: string;
  seed: number;
  players: {kind: Kind; difficulty?: DifficultyId}[];
  /** Prestige cannot win the match (WorldConfig.conquestOnly). */
  conquestOnly?: boolean;
  /** The buildings the mission is about: no seat may place another, nor
   * upgrade one into another. Whatever stands at the start is among them,
   * and a later mission keeps all of an earlier one's. */
  allows: readonly BuildingTypeId[];
  /** The mission teaches the two permanent policies: in any other, no seat
   * may choose one. */
  policies?: true;
  /** The player's seat only: the others open as in any match. */
  setup?: MissionSetup;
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
  tagline: 'Raise a town in the hills: wood, stone and charcoal.',
  briefing:
    'Kyoto, 1467. The great houses have taken their quarrel into the streets and the capital is burning. Your lord has led the household away to a valley in the mountains, with what could be carried.\n' +
    'Nothing here makes itself. Your carriers walk every log and stone from where it is made to where it is wanted, and what nobody has fetched waits at the door where you can see it. Build the town’s first chain: trees into logs, logs into charcoal.',
  seed: 1,
  players: [{kind: PlayerKind.human}],
  allows: VALLEY_ALLOWS,
  loadMap: () => mapOf(import('./maps/valley.ts')),
  objectives: [
    {
      label: 'Raise two woodcutters',
      advice: 'Under Materials and iron. Set each where trees stand close by.',
      goal: {kind: 'buildings', building: B.woodcutter, count: 2},
    },
    {
      label: 'Raise a quarry',
      advice: 'It must stand by rock: look to the south of your headquarters.',
      goal: {kind: 'buildings', building: B.quarry, count: 1},
    },
    {
      label: 'Raise a charcoal kiln',
      advice:
        'It burns two logs into one charcoal. Near the woodcutters the walk is short.',
      goal: {kind: 'buildings', building: B.charcoalKiln, count: 1},
    },
    {
      label: 'Have 8 charcoal in store',
      advice:
        'Charcoal nobody asks for is carried to the headquarters. A second kiln is quicker, if the woodcutters keep up.',
      goal: {kind: 'stored', good: G.charcoal, count: 8},
    },
  ],
};

const LEAN: MissionDef = {
  key: 'lean',
  name: 'The Lean Years',
  tagline: 'Feed the valley through a winter.',
  briefing:
    'The war has not ended, and now the harvests fail across the provinces. Starving people crowd the roads. If the valley is to take any of them in, it must grow its own rice.\n' +
    'A year has four seasons of two minutes. Paddies are planted in spring and reaped all at once in autumn, and every new settler eats a rice. Plant before spring ends, bring the harvest in, and still have rice when the next spring comes. Then raise a fort: it makes room for more people and opens the second tier.',
  seed: 2,
  players: [{kind: PlayerKind.human}],
  allows: LEAN_ALLOWS,
  loadMap: () => mapOf(import('./maps/lean.ts')),
  objectives: [
    {
      label: 'Raise three rice paddies',
      advice:
        'Under Food, on wet flat land. One not planted by the end of spring waits a year.',
      goal: {kind: 'buildings', building: B.ricePaddy, count: 3},
    },
    {
      label: 'Raise a fishery',
      advice:
        'By the water, within reach of fish. Fish feeds heavy workers and saves rice.',
      goal: {kind: 'buildings', building: B.fishery, count: 1},
    },
    {
      label: 'Harvest 24 rice',
      advice:
        'Autumn brings it all at once. Rice left at a door for two minutes spoils, so keep carriers free.',
      goal: {kind: 'made', good: G.rice, count: 24},
    },
    {
      label: 'Raise a fort',
      advice:
        'Under Military. Or raise a watchtower first and upgrade it where it stands.',
      goal: {kind: 'buildings', building: B.fort, count: 1},
    },
    {
      label: 'Grow to 32 people',
      advice:
        'The headquarters takes in one every quarter minute while it has rice and there is room. A fort adds ten places.',
      goal: {kind: 'population', count: 32},
    },
    {
      label: 'Reach the second spring with 15 rice in store',
      advice:
        'It is met once spring of year 2 has come and the stores hold 15.',
      goal: {kind: 'stored', good: G.rice, count: 15, notBefore: YEAR_TICKS},
    },
  ],
};

const IRON: MissionDef = {
  key: 'iron',
  name: 'Iron from the River Sand',
  tagline: 'Smelt iron, forge spears and arm your people.',
  briefing:
    'In the western mountains men smelt iron from black river sand in clay furnaces that burn day and night. Your lord wants such a furnace, and spears from it, before a neighbour thinks of the valley as easy.\n' +
    'Your village and its fort already stand. West of it is an outcrop streaked with iron sand. A pit digs the sand, kilns burn the charcoal, the furnace gives pig iron and steel, and a smithy forges the pig iron into tools and spears. Heavy workers eat as they work.',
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
      label: 'Dig iron sand',
      advice:
        'Put an iron-sand pit on the sand of the western outcrop. Foresters and two kilns will keep the charcoal coming.',
      goal: {kind: 'buildings', building: B.ironSandPit, count: 1},
    },
    {
      label: 'Raise a tatara furnace',
      advice: 'It takes iron sand and charcoal, two of each.',
      goal: {kind: 'buildings', building: B.tatara, count: 1},
    },
    {
      label: 'Raise a smithy',
      advice:
        'Its smith needs a hammer. On its panel you set how many of each thing to keep in store.',
      goal: {kind: 'buildings', building: B.smithy, count: 1},
    },
    {
      label: 'Forge 6 spears',
      advice:
        'Raise the spears to keep on the smithy’s panel. A tool somebody is waiting for is forged first.',
      goal: {kind: 'made', good: G.spear, count: 6},
    },
    {
      label: 'Have 12 ashigaru',
      advice:
        'Select the headquarters and order ashigaru: each takes a settler and a spear. Those inside the fort count.',
      goal: {kind: 'soldiers', count: 12, unit: U.ashigaru},
    },
  ],
};

const HARVEST: MissionDef = {
  key: 'harvest',
  name: 'Spears at Harvest',
  tagline: 'A neighbour wants your valley. Take his instead.',
  briefing:
    'Word of your furnace has travelled. A lord across the mountain is raising a town and counting your spears. That town is still bare ground, and its army will not march on you for half an hour.\n' +
    'Arm your people, hold your home and take that one. A seat with neither headquarters nor castle is out, and that is as true of yours.',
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
      label: 'Raise a watchtower',
      advice:
        'Set it where an attack would come. Soldiers never given an order walk into towers and forts: they are safe and heal there, but only musketeers fight from inside.',
      goal: {kind: 'buildings', building: B.watchtower, count: 1},
    },
    {
      label: 'Defeat your rival',
      advice:
        'Select your fort to send soldiers out. A attack-moves, W sets a spear wall, and Ctrl with a number makes a group. Bring enough to take the headquarters.',
      goal: {kind: 'rivalsBeaten'},
    },
  ],
};

const PROVINCE: MissionDef = {
  key: 'province',
  name: 'The House Laws',
  tagline: 'Settle how your town trades and who bears arms.',
  briefing:
    'Your valley is more than a village now, and a lord must say how it is governed. The great houses write their laws down: your lord will have two, one for trade and one for the army. Read both before you choose, from the Policies button on the top bar. Each is made once and never undone.\n' +
    'For trade, guilds stop your sales from lowering prices and pay more for sake, swords and tea. Free markets pay more for everything, but each sale still lowers the price, and shrines and temples help you less.\n' +
    'For the army, warrior-farmers take no rice for ashigaru and musketeers, and garrisons raise the crops nearby, but half of each building’s ashigaru go home for the harvest and samurai are few. A warrior class costs rice, stays all year, may raise any number of samurai and can build castle towns once it has a castle.\n' +
    'Then live by your laws: sell at a market, keep an army, and bring the town into winter with rice still in store.',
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
      advice:
        'The Policies button on the top bar shows what each choice does. Neither can be undone.',
      goal: {kind: 'policies'},
    },
    {
      label: 'Raise a market',
      advice:
        'Under Trade and logistics. On its panel, tick the goods to sell: logs and stone will do to start.',
      goal: {kind: 'buildings', building: B.market, count: 1},
    },
    {
      label: 'Earn 15 coin',
      advice:
        'A market sells one good every half minute. Without guilds each sale lowers that good’s price, so sell several kinds.',
      goal: {kind: 'made', good: G.coin, count: 15},
    },
    {
      label: 'Have 10 ashigaru',
      advice:
        'Order them at the headquarters. A warrior class pays them in rice; warrior-farmers inside the fort raise the crops nearby.',
      goal: {kind: 'soldiers', count: 10, unit: U.ashigaru},
    },
    {
      label: 'Reach winter with 20 rice in store',
      advice:
        'By then the harvest has shown what your army costs you, or brings.',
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
  tagline: 'Build a castle and a name worth hearing in the capital.',
  briefing:
    'The shogun commands nothing beyond his own gates. Whoever speaks for the realm next will be heard for the strength of a castle and the polish of a tea room, as much as for the number of spears.\n' +
    'Your domain stands and your rival’s is still to be built. Raise a castle to open the third tier, settle how your province is to be run, and earn prestige: a castle earns it by the minute, a tea ceremony all at once. Your rival will not be idle.',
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
      advice: 'Upgrade your fort: logs, stone and 2 pig iron.',
      goal: {kind: 'buildings', building: B.castle, count: 1},
    },
    {
      label: 'Choose both policies',
      advice:
        'The Policies button on the top bar shows what each choice does. Neither can be undone.',
      goal: {kind: 'policies'},
    },
    {
      label: 'Hold a tea ceremony',
      advice:
        'A tea plantation on a hillside grows the tea. The tea house costs coin, which a market earns.',
      goal: {kind: 'used', good: G.tea, count: 1},
    },
    {
      label: 'Reach 60 prestige',
      advice: 'A castle earns 1 a minute and each ceremony 5.',
      goal: {kind: 'prestige', count: 60},
    },
  ],
};

/** Indexed by mission id, which is also the campaign's order. */
export const MISSION_DEFS: readonly MissionDef[] = [
  VALLEY,
  LEAN,
  IRON,
  HARVEST,
  PROVINCE,
  ROAD,
];

export function missionDef(id: number): MissionDef | undefined {
  return MISSION_DEFS[id];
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

export function parseMissionId(raw: unknown): number | undefined {
  const at = MISSION_DEFS.findIndex(d => d.key === raw);
  return at < 0 ? undefined : at;
}
