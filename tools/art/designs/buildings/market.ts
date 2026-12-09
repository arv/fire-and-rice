/**
 * The market: an open yard of packed earth with two stalls under red and
 * white striped awnings, goods laid out on mats in front, the merchant's
 * coin table under a parasol, and behind them a thatched storehouse and a
 * wagon of bales. The tell is the stripes.
 *
 * It is laid out for the game camera, which looks down from the south at 55
 * degrees: a roof hides whatever lies up to about 1.5 m north of it. So the
 * awnings stand back over the sellers and leave the counters bare, and the
 * only solid roof is along the north side.
 *
 * From the pack, besides the stalls and their goods: the storehouse's walls,
 * the shop curtains and lanterns strung along its open front, a lantern post
 * by the way in, a rolled mat, the wagon, parasol, table, mats, pots, baskets and bales. Made by
 * our code: the striped awnings (Erik likes them, and the pack has none in
 * stripes), the thatch (tier I keeps it) and the trodden ground.
 */
import {
  before,
  REACH as WORK,
} from '../../../../src/render/art/workClipsTrade.ts';
import {bare, block, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** An awning: this wide, in an odd number of stripes so both ends are red. */
const AWNING_WIDTH = 2.8;
const STRIPES = 7;
/** How far it reaches back from over the counter, and its two edges. */
const REACH = {back: -1.25, front: 0.1};
const EAVE = {back: 2.35, front: 1.95};

/** A striped cloth on four poles, sloping down to the south, with a fringe
 * of flaps along its front edge. `z` is the middle of the counter. */
function awning(x: number, z: number): Part[] {
  const run = REACH.front - REACH.back;
  const drop = EAVE.back - EAVE.front;
  const slope = (Math.atan2(drop, run) * 180) / Math.PI;
  const wide = AWNING_WIDTH / STRIPES;
  const parts: Part[] = [];
  for (let i = 0; i < STRIPES; i++) {
    const surface = i % 2 === 0 ? 'vermilion' : 'cloth';
    const across = x - AWNING_WIDTH / 2 + wide * (i + 0.5);
    parts.push(
      {
        block: 'box',
        surface,
        at: [
          across,
          (EAVE.back + EAVE.front) / 2,
          z + (REACH.back + REACH.front) / 2,
        ],
        tilt: [slope, 0],
        size: [wide, 0.07, Math.hypot(run, drop)],
      },
      block(
        'box',
        surface,
        [across, EAVE.front - 0.19, z + REACH.front],
        [wide - 0.07, 0.22, 0.04],
      ),
    );
  }
  const inset = 0.08;
  for (const side of [-1, 1]) {
    const across = x + side * (AWNING_WIDTH / 2 - 0.07);
    const fall = (inset * drop) / run;
    parts.push(
      post(across, z + REACH.back + inset, EAVE.back - fall, 0, 0.25),
      post(across, z + REACH.front - inset, EAVE.front + fall, 0, 0.25),
    );
  }
  return parts;
}

/** A counter of goods, its front open to the sky, under an awning. */
function stall(x: number, z: number, goods: '01' | '02'): Part[] {
  // The counter's pivot is at one corner, and the goods are modelled where
  // they lie on it, so both go in the same place.
  const corner = [x - 1.25, 0.07, z - 0.42] as const;
  return [
    ...bare([
      piece('SM_Prop_Market_Stand_01', corner),
      piece(`SM_Prop_Market_Stand_01_Insert_${goods}`, corner),
    ]),
    // The awning keeps its snow.
    ...awning(x, z),
  ];
}

/** A rice bale lying east to west. Its pivot is in its middle. */
function bale(x: number, z: number, y = 0, scale = 0.65): Part {
  return piece('SM_Prop_StrawBag_01', [x, y + 0.47 * scale, z], 90, scale);
}

/** The merchant's low coin table, between the stalls: its middle, and half
 * its length and depth. */
export const COIN_TABLE = {x: 0, z: 0.25, halfX: 0.67, halfZ: 0.43} as const;

/** The west stall's counter: its middle along the yard, and its east end. */
export const WEST_COUNTER = {x: -2.25, z: 1.5, east: -1} as const;

/**
 * The merchant's round: on his knees at the coin table, weighing silver with
 * his face to the way in, then at the end of the west counter, showing its
 * goods to whoever comes and bowing. Both are out from under the awnings.
 */
export const MERCHANTS_ROUND = [
  {
    ...before([COIN_TABLE.x, COIN_TABLE.z], 0, WORK.weigh.ahead),
    work: 0,
    seconds: 15,
  },
  {
    x: WEST_COUNTER.east + 0.65,
    z: WEST_COUNTER.z + 0.1,
    face: 0,
    work: 1,
    seconds: 11,
  },
] as const;

const market: BuildingRecipe = {
  key: 'market',
  name: 'Market',
  size: 2,
  tell: 'red and white striped awnings over open counters',
  post: MERCHANTS_ROUND,
  parts: [
    // The market ground, trodden bare.
    block('box', 'earth', [0, 0, 0], [7.6, 0.03, 7.6]),

    // North west: the storehouse, open to the yard, its stock at the front.
    ...house({
      at: [-1.45, 0, -2.65],
      size: [4.3, 1.8],
      height: 2.1,
      front: [],
      back: ['plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.2,
      eaves: [0.35, 0.4],
    }),
    ...bare([bale(-3, -1.45), bale(-1.95, -1.45), bale(-2.48, -1.45, 0.52)]),
    // Its shop curtains and lanterns along the eave.
    piece('SM_Bld_Wall_Shop_Front_02', [-2.5, -0.62, -2.75], 0, [0.82, 1, 1]),
    piece('SM_Bld_Wall_Shop_Front_02', [-0.4, -0.62, -2.75], 0, [0.82, 1, 1]),

    ...bare([
      // North east: a wagon just in, still loaded.
      piece('SM_Veh_Wagon_01', [2.15, 0.53, -2.55], 90),
      piece('SM_Veh_Wagon_01_Wheels_01', [2.15, 0.53, -2.55], 90),
      bale(1.85, -2.85, 0.6),
      bale(1.85, -2.2, 0.6),
      bale(1.85, -2.52, 1.12),
    ]),
    // The two stalls, either side of the way in.
    ...stall(-2.25, 1.5, '01'),
    ...stall(2.25, 1.5, '02'),

    // Between them at the back, the merchant's coin table, and the parasol
    // behind where he kneels: over him, it would hide him from the camera.
    post(0, -1.15, 1.75, 0, 0.18),
    piece('SM_Prop_Umbrella_01', [0, 1.08, -1.15], 0, 1.1),
    ...bare([
      piece('SM_Prop_Table_01', [COIN_TABLE.x, 0, COIN_TABLE.z], 90, 0.9),
      piece('SM_Gen_Prop_Coin_Stack_01', [0.25, 0.27, COIN_TABLE.z]),
      piece('SM_Prop_Box_01', [-0.25, 0.27, COIN_TABLE.z], 90, 0.8),

      // South west: greengrocery on a mat.
      piece('SM_Prop_Rug_02', [-2.45, 0.03, 2.9], 0, [1.15, 1, 1]),
      piece('SM_Prop_Basket_02', [-3.25, 0.08, 2.75], 0, 1.2),
      piece('SM_Prop_Basket_Insert_01', [-3.28, 0.16, 2.75]),
      piece('SM_Prop_Basket_02', [-2.45, 0.08, 3.15], 0, 1.2),
      piece('SM_Prop_Basket_Insert_02', [-2.43, 0.17, 3.15]),
      piece('SM_Prop_Food_Raddish_02', [-1.65, 0.1, 2.9], 25, 1.2),
      piece('SM_Gen_Prop_Sack_03', [-1.2, 0.05, 2.55], 30, 1.1),

      // South east: the potter's mat.
      piece('SM_Prop_Rug_02', [2.45, 0.03, 2.9], 0, [1.15, 1, 1]),
      piece('SM_Prop_Vase_06', [1.55, 0.09, 2.65]),
      piece('SM_Prop_Pot_03', [2.2, 0.09, 3.1]),
      piece('SM_Prop_Vase_03', [2.85, 0.09, 2.7]),
      piece('SM_Prop_Pot_01', [3.35, 0.09, 3.15]),

      piece('SM_Prop_Sign_01', [0.75, 0.03, 3.5], -12),
      piece('SM_Prop_Lantern_Post_02', [-0.75, 0.03, 3.5], 15),
      piece('SM_Prop_Rug_Roll_01', [3.45, 0.17, 2.3], 10),
    ]),
  ],
};

export default market;
