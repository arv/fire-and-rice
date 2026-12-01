/**
 * Every good as one object: one of the thing, never a bundle that would be
 * counted as one. Lengths are metres, people being 1.7 m tall. A good is laid
 * out about the middle of its footprint, resting on the ground, with its long
 * side along x; the game moves whatever its parts come to onto that spot, so
 * only the parts' places against each other matter here.
 *
 * The horse is not here: it is the animal itself (src/render/art/goodsKit.ts).
 */
import type {MadeGood} from '../lib/madeGoods.ts';
import type {Part, PiecePart, Surface, Vec3} from './types.ts';

/** A shape of lib/madeGoods.ts, `at` its base. */
export interface MadePart {
  made: MadeGood;
  at?: Vec3;
  turn?: number;
  scale?: number;
}

export type GoodPart = Part | MadePart;

/** How a good lies in a stack beside a building. */
export interface Stacking {
  /** Side by side in one layer, away from the wall. */
  abreast: number;
  /** Layers on top of one another. */
  layers: number;
  /** How much of its own height each layer takes: less than 1 where one
   * settles into the next. */
  settle?: number;
  /** Its long side points away from the wall, as a standing horse does. */
  endOn?: boolean;
}

export interface GoodRecipe {
  /** The good's key (sim/defs/goods.ts). */
  key: string;
  parts: readonly GoodPart[];
  stack: Stacking;
  /** What shows in the tubs of a carrying pole, without its own basket or
   * box: only for goods carried so. */
  tub?: readonly GoodPart[];
  /** Too long to lie across somebody's back: it is carried slanting, this
   * many degrees up from level. */
  slant?: number;
}

function piece(
  name: string,
  options: Omit<PiecePart, 'piece' | 'at'> & {at?: Vec3} = {},
): PiecePart {
  const {at = [0, 0, 0], ...rest} = options;
  return {piece: name, at, ...rest};
}

function made(kind: MadeGood, at?: Vec3, scale?: number): MadePart {
  return {made: kind, ...(at && {at}), ...(scale && {scale})};
}

/** A long thing standing up in its piece, laid on its flat side. */
const LAY_UPRIGHT: readonly [number, number] = [90, 90];

/** The same turned end for end, so that its head is the end that goes up on
 * a back. */
const HEAD_FIRST: readonly [number, number] = [90, -90];

/** A tool or weapon the pack models standing, laid along x. */
function laid(
  name: string,
  tilt: readonly [number, number],
  scale = 1,
): PiecePart {
  return piece(name, {tilt, scale});
}

/** A fish lying on its side, nose along x. */
const FISH: readonly GoodPart[] = [
  {fish: 0.62, at: [0, 0, 0], tilt: [-90, 90]},
];

function stoneBlock(surface: Surface, scale: Vec3): PiecePart {
  return piece('SM_Env_Rock_Small_09', {scale, surface});
}

export const GOOD_RECIPES: readonly GoodRecipe[] = [
  {
    key: 'log',
    parts: [made('log')],
    stack: {abreast: 3, layers: 3, settle: 0.86},
  },
  {
    key: 'stone',
    // About 0.4 m across and 0.28 high: a stone a man can carry.
    parts: [stoneBlock('stone', [1.2, 1.05, 0.95])],
    stack: {abreast: 2, layers: 2, settle: 0.85},
  },
  {
    key: 'charcoal',
    parts: [
      piece('SM_Prop_Basket_01', {scale: 0.62}),
      made('charcoalLumps', [0, 0.34, 0]),
    ],
    tub: [made('charcoalLumps')],
    stack: {abreast: 2, layers: 1},
  },
  {
    key: 'ash',
    parts: [piece('SM_Gen_Prop_Sack_01', {scale: 0.85, surface: 'stone'})],
    tub: [made('ashHeap')],
    stack: {abreast: 2, layers: 1},
  },
  {
    key: 'rice',
    // A tawara, one straw bale of rice.
    parts: [piece('SM_Prop_StrawBag_01', {turn: 90, scale: 0.44})],
    stack: {abreast: 2, layers: 2, settle: 0.9},
  },
  {
    key: 'straw',
    parts: [made('sheaf')],
    stack: {abreast: 3, layers: 2, settle: 0.8},
  },
  {key: 'fish', parts: FISH, tub: FISH, stack: {abreast: 4, layers: 1}},
  {
    key: 'ironSand',
    parts: [made('ironSandTub')],
    tub: [made('ironSandHeap')],
    stack: {abreast: 2, layers: 1},
  },
  {
    key: 'sulfur',
    parts: [
      piece('SM_Prop_Box_01', {scale: 0.7}),
      made('sulfurLumps', [0, 0.04, 0], 0.9),
    ],
    tub: [made('sulfurLumps')],
    stack: {abreast: 2, layers: 1},
  },
  {key: 'pigIron', parts: [made('pigIron')], stack: {abreast: 3, layers: 2}},
  {key: 'steel', parts: [made('steel')], stack: {abreast: 4, layers: 2}},
  {
    key: 'axe',
    parts: [laid('SM_Gen_Wep_Axe_01', HEAD_FIRST)],
    stack: {abreast: 4, layers: 1},
    slant: 50,
  },
  {
    key: 'shovel',
    parts: [laid('SM_Gen_Wep_Spade_01', LAY_UPRIGHT)],
    stack: {abreast: 5, layers: 1},
    slant: 62,
  },
  {
    key: 'pick',
    parts: [laid('SM_Gen_Wep_Pickaxe_01', HEAD_FIRST)],
    stack: {abreast: 3, layers: 1},
    slant: 50,
  },
  {
    key: 'sickle',
    parts: [piece('SM_Prop_Tool_Sickle_01', {turn: 90, scale: 0.85})],
    stack: {abreast: 4, layers: 1},
  },
  {
    key: 'net',
    parts: [made('net')],
    stack: {abreast: 2, layers: 2, settle: 0.8},
  },
  {
    key: 'hammer',
    parts: [piece('SM_Prop_Tool_Hammer_01', {turn: 90, scale: 0.7})],
    stack: {abreast: 5, layers: 1},
  },
  {
    key: 'spear',
    parts: [laid('SM_Wep_Spear_01', [0, -90])],
    stack: {abreast: 6, layers: 1},
    slant: 65,
  },
  {
    key: 'armour',
    // The armour chest with its helmet on the lid: one suit.
    parts: [
      piece('SM_Prop_Armor_Storage_01', {scale: 0.85}),
      piece('SM_Chr_Attach_Helmet_02', {at: [0, 0.38, 0], scale: 0.72}),
    ],
    stack: {abreast: 2, layers: 1},
  },
  {
    key: 'matchlock',
    parts: [piece('SM_Wep_Rifle_02', {turn: 90, tilt: [0, 90], scale: 0.85})],
    stack: {abreast: 5, layers: 1},
    slant: 58,
  },
  {
    key: 'sword',
    parts: [laid('SM_Wep_Sword_01', [0, 90], 0.72)],
    stack: {abreast: 6, layers: 1},
    slant: 52,
  },
  {
    key: 'sake',
    parts: [piece('SM_Prop_Sake_Barrel_01', {scale: 0.72})],
    stack: {abreast: 2, layers: 2},
  },
  {
    key: 'saltpetre',
    parts: [
      piece('SM_Prop_Pot_03', {scale: 0.68}),
      made('saltpetreHeap', [0, 0.3, 0], 0.9),
    ],
    tub: [made('saltpetreHeap')],
    stack: {abreast: 2, layers: 1},
  },
  {
    key: 'gunpowder',
    parts: [made('powderKeg')],
    stack: {abreast: 2, layers: 2},
  },
  {
    key: 'tea',
    // A glazed tea jar with its mouth tied up in green cloth.
    parts: [
      piece('SM_Prop_Vase_02', {scale: 0.75}),
      made('teaCover', [0, 0.262, 0]),
    ],
    stack: {abreast: 2, layers: 1},
  },
  {
    key: 'coin',
    parts: [made('koban')],
    stack: {abreast: 3, layers: 2, settle: 1.5},
  },
];

/** How a horse stands in a stack of its own: one deep, side by side. */
export const HORSE_STACK: Stacking = {abreast: 1, layers: 1, endOn: true};
