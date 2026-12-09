import * as B from '../ids/buildingTypeIdEnum.ts';
/**
 * Buildings (hand-off section 6). Every number is a starting value for
 * tuning. Where the hand-off gives none the comment says "guess".
 */
import * as Tab from '../ids/buildMenuTabEnum.ts';
import * as Size from '../ids/footprintSizeEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Node from '../ids/nodeIdEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Job from '../ids/professionIdEnum.ts';
import * as Site from '../ids/siteRuleEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import type {
  BuildMenuTab,
  BuildingTypeId,
  FootprintSize,
  GoodId,
  NodeId,
  PolicyId,
  ProfessionId,
  SiteRule,
  TierId,
} from '../ids/types.ts';
import type {GoodAmounts} from './goods.ts';
import {seconds} from './time.ts';

/**
 * One way a building produces. A recipe with `gather` takes from a node
 * within `radius` tiles instead of (or as well as) eating inputs.
 */
export interface RecipeDef {
  inputs: GoodAmounts;
  outputs: GoodAmounts;
  /** One cycle with all inputs present. */
  ticks: number;
  /** Cycle length in winter, where it differs. */
  winterTicks?: number;
  /** `work`: the least time spent at the node, where it is not
   * MIN_GATHER_WORK_TICKS. */
  gather?: {node: NodeId; radius: number; work?: number};
  /** The recipe unlocks at this tier, where later than the building. */
  tier?: TierId;
}

export interface BuildingDef {
  id: BuildingTypeId;
  key: string;
  name: string;
  /** Footprint side in tiles. */
  size: FootprintSize;
  tier: TierId;
  tab: BuildMenuTab;
  site: SiteRule;
  /** `none` = no resident worker. */
  worker: ProfessionId;
  /** Workers it needs ("monks" at the temple, "merchants" in the town). */
  workers: number;
  /** Goods delivered to the site. */
  cost: GoodAmounts;
  /** False for the HQ, which a seat only starts with. */
  buildable: boolean;
  recipes: readonly RecipeDef[];
  /** What it grows by the year, and so by no recipe. */
  crops?: readonly GoodId[];
  /** What it keeps in store: any good, food only, or nothing. */
  store: 'all' | 'food' | 'none';
  /** Finished goods it can leave waiting outside before it stops
   * (`outputFull`), and how many of each input it asks to have on hand.
   * The hand-off gives neither: guesses, for task 1B. */
  outputCap: number;
  inputCap: number;
  /** Settlers appear here, and soldiers are assembled here. */
  recruits: boolean;
  /** Hit points; only military buildings and the HQ can be attacked. */
  hp: number;
  /** Soldiers it holds. */
  garrison: number;
  /** Holding a finished one opens this tier (section 5); 0 = none. */
  unlocksTier: TierId | 0;
  /** Radius of a working or aura effect (shrine, temple, scribe). */
  radius: number;
  /** Its working square can be moved away from it (sim/workArea.ts). */
  movableArea: boolean;
  /** Fog sight radius. */
  sight: number;
  /** Added to the population cap. */
  popCap: number;
  /** Neighbours work this much faster (0.1 = 10%). Auras do not stack. */
  speedAura: number;
  requiresPolicy?: PolicyId;
}

type Spec = Pick<BuildingDef, 'id' | 'key' | 'name' | 'size' | 'tier' | 'tab'> &
  Partial<BuildingDef>;

function building(spec: Spec): BuildingDef {
  const worker = spec.worker ?? Job.none;
  return {
    site: Site.buildable,
    worker,
    workers: worker === Job.none ? 0 : 1,
    cost: {},
    buildable: true,
    recipes: [],
    store: 'none',
    outputCap: 8,
    inputCap: 4,
    recruits: false,
    hp: 200, // guess: nothing but military buildings is attacked yet
    garrison: 0,
    unlocksTier: 0,
    radius: 0,
    movableArea: false,
    sight: 6, // guess
    popCap: 0,
    speedAura: 0,
    ...spec,
  };
}

function logs(n: number, stone = 0, extra: GoodAmounts = {}): GoodAmounts {
  return {
    [Good.log]: n,
    ...(stone > 0 ? {[Good.stone]: stone} : {}),
    ...extra,
  };
}

function convert(
  inputs: GoodAmounts,
  outputs: GoodAmounts,
  ticks: number,
  tier?: TierId,
): RecipeDef {
  return {inputs, outputs, ticks, ...(tier ? {tier} : {})};
}

function gather(
  node: NodeId,
  radius: number,
  outputs: GoodAmounts,
  ticks: number,
  winterTicks?: number,
  work?: number,
): RecipeDef {
  return {
    inputs: {},
    outputs,
    ticks,
    gather: work === undefined ? {node, radius} : {node, radius, work},
    ...(winterTicks ? {winterTicks} : {}),
  };
}

/** Smithy cycle: 1 pig iron + 1 charcoal → one tool, spear or armour. */
function smithing(output: GoodAmounts): RecipeDef {
  return convert({[Good.pigIron]: 1, [Good.charcoal]: 1}, output, seconds(30));
}

/** How far a rock or sand gatherer reaches (guess; its own tile for the pit,
 * which stands on its node). */
const QUARRY_RADIUS = 4;

/** How far from its building the centre of a movable work area may be put, in
 * tiles, counted as a square ring (guess: Erik said about 12). */
export const WORK_AREA_REACH = 12;

/** In id order. */
export const BUILDING_DEFS: readonly BuildingDef[] = [
  building({
    id: B.headquarters,
    key: 'headquarters',
    name: 'Headquarters',
    size: Size.L,
    tier: Tier.village,
    tab: Tab.culture,
    buildable: false,
    store: 'all',
    recruits: true,
    hp: 2500,
    sight: 12,
  }),
  building({
    id: B.woodcutter,
    key: 'woodcutter',
    name: 'Woodcutter',
    size: Size.S,
    tier: Tier.village,
    tab: Tab.materials,
    worker: Job.woodcutter,
    cost: logs(2),
    movableArea: true,
    radius: 6,
    // Wood held every economy back (Erik, 2026-12-09): felling takes 4 s,
    // not 8, so a cycle is 16 s, not 20, and a load comes 25% sooner
    // wherever the trees stand within the area. The 16 s still covers the
    // walk to the area's edge and back.
    recipes: [
      gather(Node.tree, 6, {[Good.log]: 1}, seconds(16), undefined, seconds(4)),
    ],
  }),
  building({
    id: B.charcoalKiln,
    key: 'charcoalKiln',
    name: 'Charcoal kiln',
    size: Size.S,
    tier: Tier.village,
    tab: Tab.materials,
    worker: Job.charcoalBurner,
    cost: logs(2, 1),
    recipes: [
      convert(
        {[Good.log]: 2},
        {[Good.charcoal]: 1, [Good.ash]: 1},
        seconds(30),
      ),
    ],
  }),
  building({
    id: B.quarry,
    key: 'quarry',
    name: 'Quarry',
    size: Size.S,
    tier: Tier.village,
    tab: Tab.materials,
    site: Site.onRock,
    worker: Job.quarryWorker,
    cost: logs(2),
    movableArea: true,
    radius: QUARRY_RADIUS,
    recipes: [
      gather(Node.rock, QUARRY_RADIUS, {[Good.stone]: 1}, seconds(25)),
      gather(Node.sulfurVent, QUARRY_RADIUS, {[Good.sulfur]: 1}, seconds(30)),
    ],
  }),
  building({
    id: B.ricePaddy,
    key: 'ricePaddy',
    name: 'Rice paddy',
    size: Size.M,
    tier: Tier.village,
    tab: Tab.food,
    site: Site.wetFlat,
    worker: Job.farmer,
    cost: logs(2),
    // Seasonal: the harvest is in defs/seasons.ts.
    crops: [Good.rice, Good.straw],
  }),
  building({
    id: B.fishery,
    key: 'fishery',
    name: 'Fishery',
    size: Size.S,
    tier: Tier.village,
    tab: Tab.food,
    site: Site.byWater,
    worker: Job.fisher,
    cost: logs(2),
    movableArea: true,
    radius: 6, // guess
    recipes: [
      gather(Node.fish, 6, {[Good.fish]: 1}, seconds(22.5), seconds(45)),
    ],
  }),
  building({
    id: B.market,
    key: 'market',
    name: 'Market',
    size: Size.M,
    tier: Tier.village,
    tab: Tab.logistics,
    worker: Job.merchant,
    cost: logs(3, 2),
    // Goods waiting to be sold, of all kinds together (guess).
    inputCap: 8,
    // Sales are in defs/market.ts.
  }),
  building({
    id: B.shrine,
    key: 'shrine',
    name: 'Shrine',
    size: Size.S,
    tier: Tier.village,
    tab: Tab.culture,
    worker: Job.priest,
    cost: logs(2, 1),
    radius: 6,
    speedAura: 0.1,
  }),
  building({
    id: B.watchtower,
    key: 'watchtower',
    name: 'Watchtower',
    // The three military buildings share a footprint, so that one can be
    // upgraded into the next where it stands (Erik, 2026-11-30).
    size: Size.M,
    tier: Tier.village,
    tab: Tab.military,
    cost: logs(2, 1),
    hp: 300,
    garrison: 2,
    sight: 9, // guess
  }),
  building({
    id: B.fort,
    key: 'fort',
    name: 'Fort',
    size: Size.M,
    tier: Tier.village,
    tab: Tab.military,
    cost: logs(4, 4),
    hp: 800,
    garrison: 5,
    unlocksTier: Tier.domain,
    popCap: 10,
    sight: 12, // guess
  }),
  building({
    id: B.forester,
    key: 'forester',
    name: 'Forester',
    size: Size.S,
    tier: Tier.domain,
    tab: Tab.materials,
    worker: Job.forester,
    cost: logs(2),
    movableArea: true,
    radius: 6,
    // Plants rather than produces; see FORESTER_PLANT_TICKS below.
  }),
  building({
    id: B.ironSandPit,
    key: 'ironSandPit',
    name: 'Iron-sand pit',
    size: Size.S,
    tier: Tier.domain,
    tab: Tab.materials,
    site: Site.onIronSand,
    worker: Job.digger,
    cost: logs(2),
    recipes: [gather(Node.ironSand, 0, {[Good.ironSand]: 1}, seconds(22.5))],
  }),
  building({
    id: B.tatara,
    key: 'tatara',
    name: 'Tatara furnace',
    size: Size.M,
    tier: Tier.domain,
    tab: Tab.materials,
    worker: Job.smelter,
    cost: logs(3, 4),
    recipes: [
      convert(
        {[Good.ironSand]: 2, [Good.charcoal]: 2},
        {[Good.pigIron]: 2, [Good.steel]: 1},
        seconds(60),
      ),
    ],
  }),
  building({
    id: B.smithy,
    key: 'smithy',
    name: 'Smithy',
    size: Size.S,
    tier: Tier.domain,
    tab: Tab.materials,
    worker: Job.smith,
    cost: logs(3, 2),
    recipes: [
      smithing({[Good.axe]: 1}),
      smithing({[Good.shovel]: 1}),
      smithing({[Good.pick]: 1}),
      smithing({[Good.sickle]: 1}),
      smithing({[Good.net]: 1}),
      smithing({[Good.hammer]: 1}),
      smithing({[Good.spear]: 1}),
      smithing({[Good.armour]: 1}),
      convert(
        {[Good.pigIron]: 2, [Good.charcoal]: 1},
        {[Good.matchlock]: 1},
        seconds(45),
        Tier.province,
      ),
    ],
  }),
  building({
    id: B.granary,
    key: 'granary',
    name: 'Granary',
    size: Size.M,
    tier: Tier.domain,
    tab: Tab.food,
    store: 'food',
    cost: logs(4, 3),
  }),
  building({
    id: B.sakeBrewery,
    key: 'sakeBrewery',
    name: 'Sake brewery',
    size: Size.S,
    tier: Tier.domain,
    tab: Tab.food,
    worker: Job.brewer,
    cost: logs(3, 2),
    recipes: [convert({[Good.rice]: 2}, {[Good.sake]: 1}, seconds(45))],
  }),
  building({
    id: B.stable,
    key: 'stable',
    name: 'Stable',
    size: Size.M,
    tier: Tier.domain,
    tab: Tab.logistics,
    worker: Job.groom,
    cost: logs(4, 2),
    recipes: [convert({[Good.straw]: 4}, {[Good.horse]: 1}, seconds(90))],
  }),
  building({
    id: B.scribeHouse,
    key: 'scribeHouse',
    name: 'Scribe house',
    size: Size.S,
    tier: Tier.domain,
    tab: Tab.culture,
    worker: Job.scribe,
    cost: logs(2, 1),
    radius: 8,
  }),
  building({
    id: B.temple,
    key: 'temple',
    name: 'Temple',
    size: Size.M,
    tier: Tier.domain,
    tab: Tab.culture,
    worker: Job.monk,
    cost: logs(4, 4, {[Good.coin]: 10}),
    radius: 9,
    speedAura: 0.2,
  }),
  building({
    id: B.castle,
    key: 'castle',
    name: 'Castle',
    size: Size.M,
    tier: Tier.domain,
    tab: Tab.military,
    recruits: true,
    cost: logs(6, 8, {[Good.pigIron]: 2}),
    hp: 2000,
    garrison: 10,
    unlocksTier: Tier.province,
    popCap: 20,
    sight: 15, // guess
  }),
  building({
    id: B.swordsmith,
    key: 'swordsmith',
    name: 'Swordsmith',
    size: Size.S,
    tier: Tier.province,
    tab: Tab.materials,
    worker: Job.swordsmith,
    cost: logs(3, 3, {[Good.pigIron]: 1}),
    recipes: [
      convert(
        {[Good.steel]: 1, [Good.charcoal]: 1},
        {[Good.sword]: 1},
        seconds(45),
      ),
    ],
  }),
  building({
    id: B.powderMill,
    key: 'powderMill',
    name: 'Powder mill',
    size: Size.S,
    tier: Tier.province,
    tab: Tab.military,
    worker: Job.miller,
    cost: logs(3, 3),
    recipes: [
      convert(
        {[Good.saltpetre]: 1, [Good.sulfur]: 1, [Good.charcoal]: 1},
        {[Good.gunpowder]: 2},
        seconds(45),
      ),
    ],
  }),
  building({
    id: B.harbour,
    key: 'harbour',
    name: 'Harbour',
    size: Size.L,
    tier: Tier.province,
    tab: Tab.logistics,
    site: Site.coast,
    worker: Job.harbourMaster,
    cost: logs(6, 4),
  }),
  building({
    id: B.teaPlantation,
    key: 'teaPlantation',
    name: 'Tea plantation',
    size: Size.M,
    tier: Tier.province,
    tab: Tab.culture,
    site: Site.hillside,
    worker: Job.teaFarmer,
    cost: logs(3),
    // Seasonal: the picks are in defs/seasons.ts.
    crops: [Good.tea],
  }),
  building({
    id: B.teaHouse,
    key: 'teaHouse',
    name: 'Tea house',
    size: Size.S,
    tier: Tier.province,
    tab: Tab.culture,
    worker: Job.teaMaster,
    cost: logs(3, 2, {[Good.coin]: 5}),
    // One ceremony consumes one tea; its effect is in defs/prestige.ts.
    recipes: [convert({[Good.tea]: 1}, {}, seconds(30))],
  }),
  building({
    id: B.castleTown,
    key: 'castleTown',
    name: 'Castle town',
    size: Size.L,
    tier: Tier.province,
    tab: Tab.logistics,
    site: Site.besideCastle,
    worker: Job.merchant,
    workers: 2, // guess: "merchants"
    cost: logs(8, 6, {[Good.coin]: 20}),
    radius: 12, // guess: sales within it earn more (there is no territory)
    popCap: 15,
    requiresPolicy: Policy.warriorClass,
  }),
];

export const BUILDING_TYPE_IDS: readonly BuildingTypeId[] = BUILDING_DEFS.map(
  d => d.id,
);

export function buildingDef(id: BuildingTypeId): BuildingDef {
  return BUILDING_DEFS[id - 1]!;
}

/** The forester plants one tree this often: 8 s, not 12.5, to make up for
 * most of the faster felling, 16 s (Erik, 2026-12-09). Headless matches still
 * ended with woods 3 to 4 points thinner at minute 25. */
export const FORESTER_PLANT_TICKS = seconds(8);
/** A planted sapling is a mature tree after this long. */
export const TREE_MATURE_TICKS = seconds(3 * 60);
/** The scribe surveys one paddy in this long, once. */
export const SURVEY_TICKS = seconds(60);
/** A forester or scribe works at least this long where it went, however long
 * the walk was (guess). */
export const FIELD_MIN_WORK_TICKS = seconds(3);
/** One with nowhere to go looks again this much later. */
export const FIELD_RETRY_TICKS = seconds(5);
/** A forester leaves every row and column that divides by this unplanted, so
 * that its woods can always be walked through (guess). */
export const FOREST_LANE_EVERY = 3;
