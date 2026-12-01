/**
 * The market: an open yard of packed earth with two stalls under red and
 * white striped awnings, the merchant's table under a parasol, and behind
 * them a thatched storehouse and a wagon. The tell is the stripes. No wares
 * are set out: what a market holds shows only as the game's goods.
 *
 * It is laid out for the game camera, which looks down from the south at 55
 * degrees: a roof hides whatever lies up to about 1.5 m north of it. So the
 * awnings stand back over the sellers and leave the counters bare, and the
 * only solid roof is along the north side.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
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

/** A counter, its front open to the sky, under an awning. */
function stall(x: number, z: number): Part[] {
  // The counter's pivot is at one corner.
  return [
    piece('SM_Prop_Market_Stand_01', [x - 1.25, 0.07, z - 0.42]),
    ...awning(x, z),
  ];
}

const market: BuildingRecipe = {
  key: 'market',
  name: 'Market',
  size: 2,
  tell: 'red and white striped awnings over open counters',
  parts: [
    // The market ground, trodden bare.
    block('box', 'earth', [0, 0, 0], [7.6, 0.03, 7.6]),

    // North west: the storehouse, open to the yard.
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

    // North east: a wagon just in.
    piece('SM_Veh_Wagon_01', [2.15, 0.53, -2.55], 90),
    piece('SM_Veh_Wagon_01_Wheels_01', [2.15, 0.53, -2.55], 90),

    // The two stalls, either side of the way in.
    ...stall(-2.25, 1.5),
    ...stall(2.25, 1.5),

    // Between them at the back, the merchant's table and parasol.
    post(0, -0.35, 1.75, 0, 0.18),
    piece('SM_Prop_Umbrella_01', [0, 1.08, -0.35], 0, 1.1),
    piece('SM_Prop_Table_01', [0, 0, 0.25], 90, 0.9),

    piece('SM_Prop_Sign_01', [0.75, 0.03, 3.5], -12),
  ],
};

export default market;
