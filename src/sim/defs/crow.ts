/**
 * The Crow's Harvest: a story in five chapters, each a different game. A
 * rice thief raids a village, has to grow his own, holds a pass against the
 * lord he robbed, wins a village over without burning it, and at the end
 * stands where his first victims stood.
 *
 * The words of the story are the screen's (ui/story). Here is what the sim
 * needs: who sits where, what stands, what happens when, and what wins.
 * Spots are tiles counted from the player's start, as a mission's buildings
 * are from their own seat's (tools/campaign/layout.ts finds them).
 */
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as D from '../ids/difficultyEnum.ts';
import * as G from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import type {BuildingTypeId} from '../ids/types.ts';
import type {MapFile} from '../mapFile.ts';
import type {AiProfile} from './ai.ts';
import {BUILDING_DEFS} from './buildings.ts';
import type {MissionDef, PrebuiltBuilding, ScriptStep} from './missions.ts';
import {SEASON_TICKS, YEAR_TICKS} from './seasons.ts';
import {minutes, seconds} from './time.ts';

async function mapOf(module: Promise<{default: MapFile}>): Promise<MapFile> {
  return (await module).default;
}

const NEVER = Number.MAX_SAFE_INTEGER;

/** A village that keeps to itself: it raises nothing new, arms nobody and
 * sends nobody out, for rice or for anything. It still turns out to defend
 * what it has. */
const KEEPS_HOME: Partial<AiProfile> = {
  buildOrder: [],
  armyMax: 0,
  riceRaiders: 0,
  earliestAttackTick: NEVER,
  fortFromTick: NEVER,
  castleFromTick: NEVER,
  maxForts: 0,
  weirs: 'never',
};

/* Kurose, the village of chapters 1 and 5, counted from its headquarters.
 * The granaries stand out by the paddies, well clear of the big house: men
 * left idle at one go for what is near, and it must not be the village. */
const KUROSE_GRANARIES: readonly PrebuiltBuilding[] = [
  {type: B.granary, dx: 14, dy: 6},
  {type: B.granary, dx: 6, dy: 13, facing: 2},
];
const KUROSE_FARMS: readonly PrebuiltBuilding[] = [
  {type: B.ricePaddy, dx: -3, dy: 8},
  {type: B.ricePaddy, dx: 1, dy: 11},
  {type: B.ricePaddy, dx: 5, dy: 9},
  {type: B.ricePaddy, dx: 10, dy: 3},
  {type: B.woodcutter, dx: -8, dy: -6},
  {type: B.woodcutter, dx: -10, dy: -8, facing: 2},
  {type: B.fishery, dx: -10, dy: 7},
  {type: B.quarry, dx: 13, dy: -3},
];
/** Where the hideout lies from Kurose's headquarters, and Kurose from it. */
const HIDEOUT = {dx: 47, dy: 47};
/** The band's rice store at the hideout, counted from it: where a raid's
 * rice is brought home to, whoever's band it is (chapters 1 and 5). */
const CACHE: PrebuiltBuilding = {type: B.granary, dx: 4, dy: -3};

/* What a seat may build, chapter by chapter. The raid has no town at all. */
const HOLLOW_ALLOWS: readonly BuildingTypeId[] = [
  B.woodcutter,
  B.forester,
  B.charcoalKiln,
  B.quarry,
  B.ricePaddy,
  B.fishery,
  B.watchtower,
  B.fort,
  B.granary,
];
const PASS_ALLOWS: readonly BuildingTypeId[] = [
  ...HOLLOW_ALLOWS,
  B.ironSandPit,
  B.tatara,
  B.smithy,
];
const HINOKI_ALLOWS: readonly BuildingTypeId[] = [
  ...PASS_ALLOWS,
  B.market,
  B.shrine,
  B.sakeBrewery,
  B.stable,
  B.scribeHouse,
];
const EVERYTHING: readonly BuildingTypeId[] = BUILDING_DEFS.filter(
  d => d.buildable,
).map(d => d.id);

/** The rice the band has to bring home for the raid to have been worth
 * it. */
const RICE_TO_TAKE = 40;

/** The lord's riders come back from the hunt by the north road, 22 tiles
 * above the village, and make for the band wherever it is. */
const riders = (after: number, samurai: number, line: number): ScriptStep => ({
  at: 2 * SEASON_TICKS + after,
  arrive: {seat: 2, samurai, dx: -HIDEOUT.dx + 2, dy: -HIDEOUT.dy - 22},
  line,
});

/**
 * Chapter 1. A game with no town in it: fourteen men, a village's rice to
 * raid (systems/plunder.ts) and a store in the hills to carry it home to,
 * two bags a man. The village defends itself, and its lord's riders come
 * back from the hunt before long.
 */
const RAID: MissionDef = {
  key: 'crow-raid',
  campaign: 'crow',
  name: 'Other People’s Rice',
  tagline: 'A night raid. No town, no carriers: fourteen men and a way home.',
  briefing:
    'You have no town here: only the band, and a store at the hideout. Press R and click one of Kurose’s granaries once it is in sight: each man takes two bags of rice and carries them home. ' +
    'A man with rice on his back walks slowly and fights nobody, and if he is killed the rice is lost: keep some hands free to guard the road. Each musketeer has three shots and no more.',
  seed: 101,
  players: [
    {kind: PlayerKind.human},
    {
      kind: PlayerKind.ai,
      name: 'Kurose',
      difficulty: D.normal,
      profile: KEEPS_HOME,
    },
    // The lord's riders, who are no village's: they go after the band.
    {
      kind: PlayerKind.ai,
      name: 'The lord’s riders',
      difficulty: D.normal,
      brain: 'hunter',
    },
  ],
  // The band opens at the hideout, which is the map's second start. The
  // riders have no ground of their own.
  starts: [1, 0, 0],
  truces: [[1, 2]],
  sparesCivilians: true,
  // Autumn: the paddies are being reaped as the band comes down.
  startTick: 2 * SEASON_TICKS + seconds(20),
  conquestOnly: true,
  allows: [],
  setup: {
    camp: true,
    ashigaru: 10,
    musketeers: 3,
    samurai: 1,
    buildings: [CACHE],
  },
  rivals: {
    1: {
      settlers: 16,
      ashigaru: 0,
      stock: {
        [G.log]: 20,
        [G.stone]: 10,
        [G.rice]: 20,
        [G.fish]: 8,
        [G.axe]: 2,
        [G.pick]: 1,
        [G.sickle]: 4,
        [G.net]: 1,
      },
      buildings: [
        {type: B.fort, dx: -4, dy: -5, garrison: {ashigaru: 4}},
        ...KUROSE_GRANARIES.map(g => ({...g, stock: {[G.rice]: 30}})),
        // The towers' bows reach 8 tiles and the granaries stand well beyond
        // them, by the paddies: the towers guard the fort and the big house,
        // so a raid that goes for the rice and no further never meets them.
        {type: B.watchtower, dx: -3, dy: -1, garrison: {ashigaru: 2}},
        {type: B.watchtower, dx: -8, dy: 3, garrison: {ashigaru: 2}},
        ...KUROSE_FARMS,
      ],
    },
    2: {camp: true},
  },
  script: [
    {at: 2 * SEASON_TICKS + seconds(28), line: 0},
    riders(minutes(2.25), 2, 1),
    riders(minutes(3.1), 1, 2),
  ],
  loadMap: () => mapOf(import('./maps/kurose.ts')),
  objectives: [
    {
      label: 'Bring 40 rice home to the hideout',
      advice:
        'The two granaries stand out by the paddies and hold 30 each. Two bags a man: it takes more than one trip. The fort’s men will come out for you, and riders are faster than men on foot.',
      goal: {kind: 'stored', good: G.rice, count: RICE_TO_TAKE},
    },
  ],
  fails: [
    {
      label: 'Fewer than 6 of the band are left alive',
      rule: {kind: 'soldiersBelow', count: 6},
    },
  ],
};

/** When the collector comes for the hollow's rice: the last of autumn. */
const LEVY_TICK = YEAR_TICKS + 3 * SEASON_TICKS - seconds(20);
const THAW_TICK = 2 * YEAR_TICKS;

/**
 * Chapter 2. A year against the calendar, begun in the snow: the stolen rice
 * runs down, the people of Kurose arrive with nothing, and at the end of
 * autumn the lord's collector wants his share. It can be paid, or fought.
 */
const HOLLOW: MissionDef = {
  key: 'crow-hollow',
  campaign: 'crow',
  name: 'A Bad Place for a Village',
  tagline: 'One year, begun in winter. The tax can be paid or fought.',
  briefing:
    'It is winter and the stolen rice will not last. Paddies must stand before spring ends or they wait a year. ' +
    'At the end of autumn the lord’s collector comes for 20 rice: have it in store and it is taken, or his men come to take it.',
  seed: 102,
  players: [
    {kind: PlayerKind.human},
    {
      kind: PlayerKind.ai,
      name: 'The collector’s men',
      difficulty: D.normal,
      brain: 'hunter',
    },
  ],
  startTick: 3 * SEASON_TICKS,
  conquestOnly: true,
  allows: HOLLOW_ALLOWS,
  setup: {
    settlers: 12,
    ashigaru: 6,
    stock: {
      [G.log]: 24,
      [G.stone]: 14,
      [G.rice]: 24,
      [G.fish]: 6,
      [G.axe]: 2,
      [G.shovel]: 2,
      [G.pick]: 1,
      [G.sickle]: 4,
      [G.net]: 1,
      [G.hammer]: 3,
    },
  },
  rivals: {1: {camp: true}},
  script: [
    {at: 3 * SEASON_TICKS + seconds(8), line: 0},
    {at: YEAR_TICKS, arrive: {seat: 0, settlers: 6, dx: 14, dy: 16}, line: 1},
    {
      at: YEAR_TICKS + SEASON_TICKS,
      arrive: {seat: 0, settlers: 4, dx: 14, dy: 16},
      line: 2,
    },
    {at: YEAR_TICKS + 2 * SEASON_TICKS, line: 3},
    {
      at: LEVY_TICK,
      levy: {
        good: G.rice,
        count: 20,
        orElse: {seat: 1, ashigaru: 8, samurai: 1, dx: 22, dy: 24},
        lineElse: 5,
      },
      line: 4,
    },
  ],
  loadMap: () => mapOf(import('./maps/hollow.ts')),
  objectives: [
    {
      label: 'Have three rice paddies',
      advice:
        'On wet flat land, before spring is over. The snow slows building: start now.',
      goal: {kind: 'buildings', building: B.ricePaddy, count: 3},
    },
    {
      label: 'Settle the tax at the end of autumn',
      advice:
        '20 rice in store when the collector comes, and it is paid. Short of it, nine armed men come for the headquarters.',
      goal: {kind: 'armyGone', seat: 1, notBefore: LEVY_TICK + 1},
    },
    {
      label: 'Be 36 people',
      advice:
        'A headquarters has room for 30, and Kurose is walking in. A fort makes room for ten more.',
      goal: {kind: 'population', count: 36},
    },
    {
      label: 'See the thaw with 10 rice in store',
      advice: 'Checked when the next spring comes.',
      goal: {kind: 'stored', good: G.rice, count: 10, notBefore: THAW_TICK},
    },
  ],
};

/** The first snow: an army that cannot be fed over the mountain goes home. */
const SNOW_TICK = 3 * SEASON_TICKS;
/** Where the lord's men form up, on their own side of the mountain. */
const MUSTER = {dx: 35, dy: 35};

const wave = (
  at: number,
  ashigaru: number,
  samurai = 0,
  line?: number,
): ScriptStep => ({
  at,
  arrive: {seat: 1, ashigaru, samurai, ...MUSTER},
  ...(line === undefined ? {} : {line}),
});

/**
 * Chapter 3. A siege against the clock. The lord's men come over the pass in
 * five waves, each heavier, and there is no beating them all: the valley has
 * only to stand until the snow.
 */
const PASS: MissionDef = {
  key: 'crow-pass',
  campaign: 'crow',
  name: 'Snow in the Pass',
  tagline: 'Hold the valley against five waves, until the first snow.',
  briefing:
    'The lord’s men are coming over the mountain, more each time, and they cannot all be beaten. Hold until winter. ' +
    'Arm carriers at the headquarters while the spears last. Lose the headquarters and it is over.',
  seed: 103,
  players: [
    {kind: PlayerKind.human},
    {
      kind: PlayerKind.ai,
      name: 'Lord Uesaka’s men',
      difficulty: D.normal,
      brain: 'hunter',
    },
  ],
  conquestOnly: true,
  allows: PASS_ALLOWS,
  setup: {
    settlers: 20,
    ashigaru: 6,
    musketeers: 2,
    samurai: 2,
    stock: {
      [G.log]: 40,
      [G.stone]: 40,
      [G.rice]: 40,
      [G.fish]: 12,
      [G.axe]: 2,
      [G.shovel]: 2,
      [G.pick]: 2,
      [G.sickle]: 2,
      [G.net]: 1,
      [G.hammer]: 4,
      [G.spear]: 10,
      [G.gunpowder]: 18,
    },
    buildings: [
      {type: B.fort, dx: 11, dy: 9, garrison: {ashigaru: 5}},
      {type: B.watchtower, dx: 16, dy: 12, garrison: {musketeers: 2}},
      {type: B.watchtower, dx: 11, dy: 15, garrison: {musketeers: 2}},
      {type: B.ricePaddy, dx: -8, dy: 6, facing: 2},
      {type: B.ricePaddy, dx: -4, dy: 10},
      {type: B.woodcutter, dx: 4, dy: -7},
      {type: B.woodcutter, dx: 6, dy: -7},
      {type: B.quarry, dx: 10, dy: -1},
      {type: B.fishery, dx: -10, dy: 8, facing: 2},
      {type: B.granary, dx: -4, dy: -1},
    ],
  },
  rivals: {1: {camp: true}},
  script: [
    {at: seconds(8), line: 0},
    wave(seconds(40), 7, 0, 1),
    wave(minutes(1) + seconds(40), 9),
    wave(minutes(2) + seconds(40), 8, 1, 2),
    wave(minutes(3) + seconds(40), 9, 2),
    wave(minutes(4) + seconds(40), 12, 4, 3),
    {at: SNOW_TICK - seconds(25), line: 4},
  ],
  loadMap: () => mapOf(import('./maps/pass.ts')),
  objectives: [
    {
      label: 'Hold the valley until the first snow',
      advice:
        'They come down off the mountain by the fort. Riders break on a spear wall; a volley breaks spearmen.',
      goal: {kind: 'survive', until: SNOW_TICK},
    },
  ],
};

/** Hinoki's headquarters from the player's, and the two ways the raiders
 * come down from the north: one nearer the village, one nearer the player. */
const HINOKI = {dx: -61, dy: -1};
const WEST_ROAD = {dx: -43, dy: -43};
const EAST_ROAD = {dx: 3, dy: -41};

const raid = (
  at: number,
  road: {dx: number; dy: number},
  ashigaru: number,
  samurai = 0,
  line?: number,
): ScriptStep => ({
  at,
  arrive: {seat: 2, ashigaru, samurai, ...road},
  ...(line === undefined ? {} : {line}),
});

/** The rice the band may get home before nobody on the plain believes the
 * Crow can keep what is his. */
const RICE_TO_HINOKI = 20;

/** A party of the band down the east road for the player's rice, and
 * nothing else (systems/plunder.ts). */
const riceRaid = (at: number, ashigaru: number, line?: number): ScriptStep => ({
  at,
  arrive: {seat: 3, ashigaru, ...EAST_ROAD},
  ...(line === undefined ? {} : {line}),
});

/**
 * Chapter 4. A village to be won, not beaten: it swears itself to whoever
 * has three times its spears and three times its rice at the end of two
 * seasons running. Meanwhile it has to be kept alive, and so does home: the
 * band the Crow used to lead comes down both roads, and one army cannot
 * stand in two places. At harvest the east road brings raiders for the
 * player's rice (systems/plunder.ts), who fight nobody and burn nothing:
 * what they get home to the band's store is counted against him.
 */
const STUBBORN: MissionDef = {
  key: 'crow-hinoki',
  campaign: 'crow',
  name: 'The Stubborn Village',
  tagline: 'Two towns to guard with one army, and an oath to win.',
  briefing:
    'Hinoki pays no tax. The lord wants its oath, not its ashes: you are at peace with it, and it must not fall. ' +
    'It offers its oath once your army and your year’s rice have both been three times its own at the end of two seasons running. ' +
    'The band comes down two roads meanwhile: spears on the west road for Hinoki, and at harvest raiders on the east road for your rice, two bags a man.',
  seed: 104,
  players: [
    {kind: PlayerKind.human},
    {
      kind: PlayerKind.ai,
      name: 'Hinoki',
      difficulty: D.easy,
      profile: {...KEEPS_HOME, armyMax: 4},
    },
    {
      kind: PlayerKind.ai,
      name: 'O-Tsuna’s band',
      difficulty: D.normal,
      brain: 'hunter',
      prey: [0, 1],
    },
    // Those of the band who come at harvest for rice and nothing else.
    {
      kind: PlayerKind.ai,
      name: 'The band’s raiders',
      difficulty: D.normal,
      brain: 'hunter',
      loots: true,
    },
  ],
  // The player in the south-east, Hinoki in the south-west. The band has
  // no ground of its own, only a store in the hills between the roads.
  starts: [1, 2, 0, 0],
  conquestOnly: true,
  allows: HINOKI_ALLOWS,
  truces: [
    [0, 1],
    [2, 3],
  ],
  setup: {
    settlers: 26,
    ashigaru: 6,
    stock: {
      [G.log]: 40,
      [G.stone]: 30,
      [G.rice]: 36,
      [G.fish]: 12,
      [G.axe]: 3,
      [G.shovel]: 3,
      [G.pick]: 2,
      [G.sickle]: 5,
      [G.net]: 2,
      [G.hammer]: 4,
      [G.spear]: 10,
    },
    buildings: [
      {type: B.fort, dx: -3, dy: -5},
      {type: B.ricePaddy, dx: -9, dy: 5},
      {type: B.ricePaddy, dx: -9, dy: 11},
      {type: B.ricePaddy, dx: -11, dy: 8},
      {type: B.ricePaddy, dx: -8, dy: 14},
      {type: B.woodcutter, dx: 6, dy: -6},
      {type: B.woodcutter, dx: 8, dy: -4},
      {type: B.quarry, dx: 1, dy: -7},
      {type: B.fishery, dx: -9, dy: 8},
      {type: B.charcoalKiln, dx: 3, dy: -5},
    ],
  },
  rivals: {
    1: {
      settlers: 10,
      ashigaru: 0,
      buildings: [
        // One tower, unmanned: its workers run to the bows when the band
        // comes (watchtower.ts), and it is not enough to hold the village.
        {type: B.watchtower, dx: -4, dy: -4},
        {type: B.ricePaddy, dx: -8, dy: -5},
        {type: B.woodcutter, dx: -6, dy: 5},
        {type: B.fishery, dx: -6, dy: -5},
      ],
    },
    2: {camp: true},
    // Where the harvest's raiders bring what they take: in the hills the
    // two roads come down from.
    3: {camp: true, buildings: [{type: B.granary, dx: 0, dy: 0}]},
  },
  script: [
    {at: seconds(8), line: 0},
    {at: minutes(2.5), line: 1},
    raid(minutes(3.5), WEST_ROAD, 5, 0, 2),
    // Autumn: the paddies are stacked, and the east road is for rice.
    riceRaid(minutes(5), 6, 3),
    raid(minutes(6.5), WEST_ROAD, 6, 1),
    riceRaid(minutes(6.5), 6),
    // For whoever was not three times as strong when autumn ended: every
    // season after, both roads again, and heavier.
    raid(minutes(9), WEST_ROAD, 8, 2),
    raid(minutes(9), EAST_ROAD, 7, 1),
    raid(minutes(11.5), WEST_ROAD, 9, 3),
    raid(minutes(11.5), EAST_ROAD, 8, 2),
    raid(minutes(14), WEST_ROAD, 10, 4),
    raid(minutes(14), EAST_ROAD, 9, 3),
  ],
  loadMap: () => mapOf(import('./maps/hinoki.ts')),
  objectives: [
    {
      label: 'Stand 6 soldiers at Hinoki',
      advice:
        'West, across the plain. Its people will not fight you, and the band’s west road ends at its headquarters.',
      goal: {kind: 'gathered', ...HINOKI, radius: 10, count: 6},
    },
    {
      label: 'Have 13 soldiers',
      advice:
        'Hinoki has four: three times that, and one over. A carrier and a spear each, ordered at the headquarters. A smithy makes more spears.',
      goal: {kind: 'soldiers', count: 13},
    },
    {
      label: 'Reap 40 rice',
      advice:
        'Hinoki reaps 12 from its one paddy. Your four bring in 48, if their farmers live to autumn. ' +
        'The raiders take it from the store and the paddies’ doors. One killed with rice on his back drops it for you, and what reaches their store in the northern hills can be raided back: R, and click it.',
      goal: {kind: 'made', good: G.rice, count: 40},
    },
    {
      label: 'Take Hinoki’s oath',
      advice:
        'It is offered at the end of a season, the first chance being the end of winter. Accept it when it comes.',
      goal: {kind: 'vassal', seat: 1},
    },
  ],
  fails: [
    {label: 'Hinoki falls', rule: {kind: 'seatFell', seat: 1}},
    {
      label: `The band gets ${RICE_TO_HINOKI} rice home to its store`,
      rule: {kind: 'seatStores', seat: 3, good: G.rice, count: RICE_TO_HINOKI},
    },
  ],
};

/** The rice the band may get home to its store before the village cannot
 * go on. */
const RICE_TO_LOSE = 60;

/** The band's raid on the harvest of the chapter's nth autumn: down from
 * the hills a little after the reaping starts. */
const harvestRaid = (
  year: number,
  ashigaru: number,
  samurai: number,
  line?: number,
): ScriptStep => ({
  at: year * YEAR_TICKS + 2 * SEASON_TICKS + seconds(40),
  arrive: {
    seat: 2,
    ashigaru,
    samurai,
    dx: HIDEOUT.dx - 12,
    dy: HIDEOUT.dy - 12,
  },
  ...(line === undefined ? {} : {line}),
});

/**
 * Chapter 5. The first chapter turned about, and the whole game: Kurose is
 * the player's, the band in the hills is somebody else's, and it comes for
 * the granaries at harvest the way the player once did.
 */
const HARVEST: MissionDef = {
  key: 'crow-harvest',
  campaign: 'crow',
  name: 'The Crow’s Harvest',
  tagline: 'The first raid, from the other side. Keep the granaries.',
  briefing:
    'Kurose is yours now, and the whole game with it. The band in the hills comes for the rice at every harvest, the way you once did: ' +
    'two bags a man from the paddies and the granaries, and home with it. A raider killed on the road drops his rice for you. Bring the harvest in, keep them from getting 60 rice home, and end it at their camp.',
  seed: 105,
  players: [
    {kind: PlayerKind.human},
    // A camp, not a town: one fort, and few to hold it.
    {
      kind: PlayerKind.ai,
      name: 'The band’s camp',
      difficulty: D.easy,
      profile: {...KEEPS_HOME, armyMax: 7, maxForts: 1},
    },
    // The band's raiders, who come for the rice and nothing else.
    {
      kind: PlayerKind.ai,
      name: 'The band’s raiders',
      difficulty: D.normal,
      brain: 'hunter',
      loots: true,
    },
  ],
  starts: [0, 1, 1],
  truces: [[1, 2]],
  sparesCivilians: true,
  // Summer: the first harvest, and the first raid, are a season off.
  startTick: SEASON_TICKS,
  conquestOnly: true,
  allows: EVERYTHING,
  policies: true,
  setup: {
    settlers: 30,
    ashigaru: 4,
    stock: {
      [G.log]: 50,
      [G.stone]: 40,
      [G.rice]: 40,
      [G.fish]: 15,
      [G.axe]: 3,
      [G.shovel]: 3,
      [G.pick]: 2,
      [G.sickle]: 6,
      [G.net]: 2,
      [G.hammer]: 4,
      [G.spear]: 6,
    },
    buildings: [
      {type: B.fort, dx: -4, dy: -5, garrison: {ashigaru: 4}},
      ...KUROSE_GRANARIES,
      // The towers guard the big house, out of bow range of the granaries
      // and paddies: the raiders go for the rice, and are met on the road
      // by the soldiers, not by the bows.
      {type: B.watchtower, dx: -3, dy: -1, garrison: {ashigaru: 2}},
      {type: B.watchtower, dx: -8, dy: 3, garrison: {ashigaru: 2}},
      ...KUROSE_FARMS,
      {type: B.smithy, dx: -5, dy: 1, facing: 2},
      {type: B.tatara, dx: 5, dy: 4},
      {type: B.charcoalKiln, dx: 2, dy: -5},
      {type: B.charcoalKiln, dx: 5, dy: -5},
      {type: B.forester, dx: -10, dy: -4},
      {type: B.ironSandPit, dx: 17, dy: -8},
    ],
  },
  // The raiders bring what they take to the store the Crow's own band
  // once filled.
  rivals: {
    1: {settlers: 14, ashigaru: 6},
    2: {camp: true, buildings: [CACHE]},
  },
  script: [
    {at: SEASON_TICKS + seconds(8), line: 0},
    // Every autumn, when the granaries are filling.
    harvestRaid(0, 6, 0, 1),
    harvestRaid(1, 7, 1, 2),
    harvestRaid(2, 9, 2),
    harvestRaid(3, 11, 3),
    harvestRaid(4, 13, 4),
  ],
  loadMap: () => mapOf(import('./maps/kurose.ts')),
  objectives: [
    {
      label: 'Bring in 60 rice',
      advice:
        'Four paddies stand. The harvest swamps the carriers: keep some free. Rice left stacked at a paddy’s door is there for the band to take.',
      goal: {kind: 'made', good: G.rice, count: 60},
    },
    {
      label: 'Break the band’s camp in the hills',
      advice:
        'South-east, over the mountain: the hideout you once set out from. It falls with its headquarters. ' +
        'The band’s store stands by it, and what is in it can be raided back: R, and click it.',
      goal: {kind: 'rivalsBeaten'},
    },
  ],
  fails: [
    {
      label: 'The band has 60 rice in its store at the camp',
      rule: {kind: 'seatStores', seat: 2, good: G.rice, count: RICE_TO_LOSE},
    },
  ],
};

/** In the story's order. */
export const CROW_DEFS: readonly MissionDef[] = [
  RAID,
  HOLLOW,
  PASS,
  STUBBORN,
  HARVEST,
];
