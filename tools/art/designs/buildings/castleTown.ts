/**
 * Castle town (L): a shopping street. Four shops open onto a street that runs
 * in from the south, under the pack's grey-blue tiles, and the two-storey
 * house of the leading merchant closes its far end. The street runs away from
 * the camera so it stays open to view: each row of two shops lies under one
 * long roof along the street, and the merchant's roof turns across it.
 *
 * Every shop is a little different, each from the pack's own shop pieces:
 * the sake seller behind a red-framed counter, the rice dealer under hanging
 * shop curtains, the potter's wares under a patterned cloth, and a general
 * store under a tiled hood.
 *
 * The merchant's house rises a second storey out of its roof, the tallest
 * thing on the street; a gabled porch over its door closes the street's
 * end, and the owner's banners flank the way in.
 *
 * Still made by our code: only the dark inside the open shops.
 * (Two shops share a roof to stay within the triangle budget: each roof's
 * gable ends cost about 2,900 triangles.)
 */
import {before, REACH} from '../../../../src/render/art/workClipsTrade.ts';
import {darkRoom, flag, piece, post} from '../../recipes/kit.ts';
import type {WallKind} from '../../recipes/kit.ts';
import {walls} from '../../recipes/kitCulture.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** Every shop is this wide and deep, with walls this high. */
const WIDE = 2.8;
const DEEP = 3;
const SHOP_HIGH = 2.6;
/** The middle of each row of shops, east or west of the street. */
const ROW = 3.6;
/** The two shops' middles along a row: the back one, then the front. */
const BACK = -0.3;
const FRONT = 3.4;
/** Where the row's eave skirt ends over the street: wares stand past it. */
const STALL = ROW - WIDE / 2 - 0.85;

/** The rice dealer's basket, out before his shop at the way in. */
export const RICE_BASKET = {x: -ROW + 0.9, z: FRONT + DEEP / 2 + 0.45} as const;

/**
 * A shop's walls and its dark inside. `side` is -1 west of the street, 1
 * east. A back shop is open to the street; a front shop is open to the
 * south, to the way in and the camera.
 */
function shop(side: -1 | 1, z: number): Part[] {
  const x = side * ROW;
  const front = z === FRONT;
  const street: WallKind[] = front ? ['lattice'] : [];
  const outer: WallKind[] = ['plain'];
  return [
    ...walls({
      at: [x, 0, z],
      size: [WIDE, DEEP],
      height: SHOP_HIGH,
      front: front ? [] : ['slats'],
      back: ['plain'],
      left: side === -1 ? outer : street,
      right: side === -1 ? street : outer,
    }),
    darkRoom([x, 0.02, z], [WIDE - 0.4, SHOP_HIGH - 0.3, DEEP - 0.4]),
  ];
}

/** The one long roof over a row of two shops, its ridge along the street. */
function row(side: -1 | 1): Part[] {
  const run = WIDE / 2 + 0.35;
  const rise = 1.3;
  return tileGable({
    at: [side * ROW, eaveY(SHOP_HIGH, WIDE / 2, run, rise), (BACK + FRONT) / 2],
    turn: 90,
    length: FRONT - BACK + DEEP + 0.3,
    run,
    rise,
    overhang: 0.45,
    // The north end runs under the merchant's eaves, out of the camera's
    // sight: left open, it saves a gable's 1,500 triangles.
    ends: [true, false],
    colour: 'blue',
  });
}

/** Sake, sold over a red-framed counter set out in the street. */
function sakeShop(): Part[] {
  const x = -STALL;
  return [
    ...shop(-1, BACK),
    piece('SM_Bld_Wall_Shop_Front_01', [x - 0.55, 0, BACK], 90, 0.6),
    piece('SM_Prop_Sake_Bottle_02', [x - 0.2, 0.42, BACK - 0.4]),
    piece('SM_Prop_Sake_Bottle_03', [x - 0.25, 0.42, BACK + 0.3]),
    piece('SM_Prop_Sake_Barrel_01', [x, 0, BACK + 1.25], 30, 0.75),
    piece('SM_Prop_Sign_01', [x, 0, BACK - 1.3], 90, 0.9),
  ];
}

/** Rice, under shop curtains hung across its open south front. */
function riceShop(): Part[] {
  const x = -ROW;
  const z = FRONT + DEEP / 2;
  return [
    ...shop(-1, FRONT),
    piece('SM_Bld_Wall_Shop_Front_02', [x, 1.05, z + 0.05], 0, [1.05, 1, 1]),
    piece('SM_Prop_StrawBag_01', [x - 0.75, 0, z + 0.5], 10),
    piece('SM_Prop_Basket_02', [RICE_BASKET.x, 0, RICE_BASKET.z], 0, 1.2),
  ];
}

/** The potter's wares on a stall under a patterned cloth, in the street. */
function potter(): Part[] {
  const x = STALL;
  return [
    ...shop(1, BACK),
    piece('SM_Bld_Awning_02', [x + 0.2, 0, BACK], -90, [1.35, 1, 1]),
    piece('SM_Prop_Table_01', [x - 0.2, 0, BACK], 0, [1, 1.3, 1.1]),
    piece('SM_Prop_Vase_06', [x - 0.2, 0.4, BACK - 0.5]),
    piece('SM_Prop_Vase_02', [x - 0.2, 0.4, BACK]),
    piece('SM_Prop_Pot_03', [x - 0.2, 0.4, BACK + 0.5], 0, 0.8),
    piece('SM_Prop_Pot_01', [x, 0, BACK + 1.25]),
  ];
}

/** A general store: shelves under a tiled hood on its south front. */
function store(): Part[] {
  const x = ROW;
  const z = FRONT + DEEP / 2;
  return [
    ...shop(1, FRONT),
    piece('SM_Bld_Awning_04', [x, 0, z + 0.2], 0, [1.1, 0.85, 0.8]),
    piece('SM_Prop_Shelf_03', [x, 0, z + 0.2], 0, 0.9),
    piece('SM_Prop_Bowl_03', [x - 0.4, 0.5, z + 0.2], 0, 1.2),
    piece('SM_Prop_Pot_02', [x + 0.35, 0.5, z + 0.2]),
  ];
}

/** The two-storey house of the town's leading merchant. */
function merchantHouse(): Part[] {
  const z = -4.1;
  const high = 3.2;
  const run = 1.75;
  const rise = 1.6;
  const eave = eaveY(high, 1.4, run, rise);
  /** The upper storey's half depth, and its floor: just under where the
   * lower roof passes its walls, so they rise out of the tiles. */
  const upperHalf = 0.9;
  const upper = eave + (rise * (run - upperHalf)) / run - 0.05;
  const upperHigh = 2;
  return [
    ...walls({
      at: [0, 0, z],
      size: [7, 2.8],
      height: high,
      front: ['lattice', 'door', 'lattice'],
      back: ['plain', 'plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
    }),
    ...tileGable({
      at: [0, eave, z],
      length: 7.8,
      run,
      rise,
      overhang: 0.7,
      colour: 'blue',
    }),
    // The second storey, standing on a hidden floor inside the roof below.
    ...walls({
      at: [0, upper, z],
      size: [4, upperHalf * 2],
      height: upperHigh,
      front: ['lattice', 'lattice'],
      back: ['plain', 'plain'],
      left: ['slats'],
      right: ['slats'],
    }),
    ...tileGable({
      at: [0, eaveY(upper + upperHigh, upperHalf, upperHalf + 0.35, 1.05), z],
      length: 4.7,
      run: upperHalf + 0.35,
      rise: 1.05,
      overhang: 0.55,
      colour: 'blue',
    }),
    // A gabled porch on two posts over the door, its far end in the roof:
    // it closes the street's view with a gable, and hangs the house's
    // patterned cloth.
    post(-0.95, z + 2.35, 2.6, 0, 0.26),
    post(0.95, z + 2.35, 2.6, 0, 0.26),
    ...tileGable({
      at: [0, 2.7, z + 1.75],
      turn: 90,
      length: 1.7,
      run: 1.15,
      rise: 0.85,
      overhang: 0.45,
      ends: [true, false],
      colour: 'blue',
    }),
    piece('SM_Bld_Awning_03', [0, 1.95, z + 1.5], 0, [1.15, 1, 1]),
  ];
}

/** The leading merchant's low table, set out in the street before his
 * door, west of the middle so that the potter's awning does not hide it: its
 * middle, and half its length and depth. */
export const SILVER_TABLE = {
  x: -0.3,
  z: -1.0,
  halfX: 0.67,
  halfZ: 0.43,
} as const;

/**
 * The merchant's round: on his knees at the table before his door, weighing
 * silver with his face down the street, then out at the way in, where he is
 * seen from every side, showing the rice dealer's wares and bowing to whoever
 * comes.
 */
export const TOWN_ROUND = [
  {
    ...before([SILVER_TABLE.x, SILVER_TABLE.z], 0, REACH.weigh.ahead),
    work: 0,
    seconds: 16,
  },
  {
    x: RICE_BASKET.x + 0.65,
    z: RICE_BASKET.z + 0.1,
    face: 0,
    work: 1,
    seconds: 15,
  },
] as const;

const castleTown: BuildingRecipe = {
  key: 'castleTown',
  name: 'Castle town',
  size: 3,
  tell: 'a street of tile-roofed shops, each with its own front and sign',
  post: TOWN_ROUND,
  parts: [
    ...merchantHouse(),
    // The table silver is weighed at, with the day's takings on it.
    piece('SM_Prop_Table_01', [SILVER_TABLE.x, 0, SILVER_TABLE.z], 90, 0.9),
    piece('SM_Gen_Prop_Coin_Stack_01', [
      SILVER_TABLE.x + 0.25,
      0.27,
      SILVER_TABLE.z,
    ]),
    piece(
      'SM_Prop_Box_01',
      [SILVER_TABLE.x - 0.25, 0.27, SILVER_TABLE.z],
      90,
      0.8,
    ),
    ...sakeShop(),
    ...riceShop(),
    ...potter(),
    ...store(),
    // One long roof over each row of two shops.
    ...row(-1),
    ...row(1),
    // The owner's banners either side of the way in.
    flag(-1.45, 5.55, 4.2, 0),
    flag(1.45, 5.55, 4.2, 180),
  ],
};

export default castleTown;
