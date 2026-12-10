/**
 * The carrier: a plain settler, in three looks by what he carries, and in
 * three sets of clothes. Most of the people on a map are carriers, and from
 * above a hat hides the rest: under one straw hat they were all yellow dots.
 *
 * Most goods ride on a wooden back frame (a shoiko), which he wears empty
 * too: two uprights, three rails and a ledge to stand the load on, with his
 * arms free. Small and loose goods go in the two tubs of a carrying pole,
 * which he takes up only while he has some; casks and chests hang from the
 * same pole's cords, without the tubs. Which goods those are is the game's to
 * say (src/render/art/peopleLayer.ts).
 *
 * The numbers are measured on the pack's pieces. The shoulders top out about
 * 1.47 m up, and the middle of the pole's bar is 1.18 m above its own pivot
 * (the bottom of its tubs). The skull reaches 0.22 m above the head joint.
 */
import type {Outfit} from '../../lib/dress.ts';
import type {Headwear} from '../../lib/headwear.ts';
import type {Surface, Vec3} from '../../recipes/types.ts';
import type {Item, Pose, UnitRecipe} from '../../recipes/unitTypes.ts';

const WORKER = 'SK_Chr_Generic_Male_01';

const STAND: Pose = {
  upperarm_l: [0.28, -1, 0],
  lowerarm_l: [0.12, -1, 0.15],
  upperarm_r: [-0.28, -1, 0],
  lowerarm_r: [-0.12, -1, 0.15],
};

/**
 * Elbows forward and a little out, forearms back up to the bar, so that each
 * open hand lies over it just outside the shoulder.
 */
const POLE: Pose = {
  upperarm_l: [0.182, -0.099, 0.283],
  lowerarm_l: [0.1, 0.55, -0.83],
  upperarm_r: [-0.182, -0.099, 0.283],
  lowerarm_r: [-0.1, 0.55, -0.83],
};

/** One carrier's clothes, and what is on his head. */
interface Clothes {
  outfit: Outfit;
  head: readonly Item[];
}

const worn = (wear: Headwear): Item => ({wear, on: 'head', at: [0, 0, 0]});

const CLOTHES: readonly [Clothes, ...Clothes[]] = [
  // A straw hat gone grey in the weather. High enough that the skull stays
  // inside the crown, and the brim clears the face.
  {
    outfit: {},
    head: [
      worn({
        kind: 'kasa',
        radius: 0.25,
        height: 0.14,
        colour: 0xa3a3a0,
        bleached: true,
      }),
    ],
  },
  // A faded cloth over the crown.
  {
    outfit: {
      trousers: 0x6f6a62,
      sash: 0x6f4a3a,
      wraps: 0x8c8c8c,
      beard: 'chin',
    },
    head: [worn({kind: 'headcloth', colour: 0x8496a0})],
  },
  // Bareheaded but for a band, his hair tied up.
  {
    outfit: {
      coat: 'oneSleeve',
      trousers: 0x6f665e,
      sash: 0x4d4a4c,
      wraps: 0x75716e,
      skin: 0xb97a52,
    },
    head: [
      {
        piece: 'SM_Chr_Attach_Hair_09',
        on: 'head',
        at: [0, 0.05, 0.01],
        surface: 'charred',
        squeeze: 0.82,
      },
      worn({kind: 'headcloth', colour: 0xd3d9e2, band: true}),
    ],
  },
];

/** A look in every set of clothes: the first is the recipe's own. */
function dressed(
  items: readonly Item[],
  more: Outfit = {},
): Pick<UnitRecipe, 'outfit' | 'items' | 'others'> {
  const [first, ...others] = CLOTHES.map(({outfit, head}) => ({
    outfit: {...outfit, ...more},
    items: [...items, ...head],
  }));
  return {...first!, others};
}

/** A bar of the frame or a strap: `at` is the middle of its underside, from
 * the chest joint. */
function bar(surface: Surface, at: Vec3, size: Vec3): Item {
  return {block: 'box', surface, on: 'spine_03', at, size};
}

/** How far behind the chest joint the uprights stand, against the back. */
const BACK = -0.165;

const FRAME: readonly Item[] = [
  ...[-0.16, 0.16].flatMap(x => [
    // The upright, and the arm of the ledge that sticks out behind it.
    bar('wood', [x, -0.34, BACK], [0.045, 0.64, 0.045]),
    bar('wood', [x, -0.34, BACK - 0.12], [0.045, 0.045, 0.28]),
  ]),
  ...[-0.2, 0.02, 0.22].map(y => bar('wood', [0, y, BACK], [0.4, 0.04, 0.035])),
  bar('wood', [0, -0.34, BACK - 0.25], [0.37, 0.045, 0.04]),
];

const carrier: UnitRecipe = {
  key: 'carrier',
  name: 'Carrier',
  body: WORKER,
  pose: STAND,
  ...dressed(FRAME, {straps: 0x5a4638}),
};

// Bar, cords and both tubs are one piece. At full size it is 1.93 m across;
// at 0.85 it is 1.64 m, and the tubs start at knee height. The bar rests on
// the shoulders, behind the neck.
const POLE_PIECE: Item = {
  piece: 'SM_Prop_Bucket_Carrying_01',
  on: 'spine_03',
  at: [0, -0.865, -0.055],
  scale: 0.85,
};

/** In the piece's own metres, over the tubs and their handles, and under the
 * tops of the cords: what reaches higher is the bar and the cords. */
const OVER_THE_TUBS = 0.6;

const carrierPole: UnitRecipe = {
  key: 'carrierPole',
  name: 'Carrier with a pole',
  body: WORKER,
  pose: POLE,
  // Both close over the bar, which hangs from the spine, not from them.
  hands: {hand_l: 'bar', hand_r: 'bar'},
  ...dressed([POLE_PIECE]),
};

const carrierSling: UnitRecipe = {
  ...carrierPole,
  key: 'carrierSling',
  name: 'Carrier with a slung load',
  ...dressed([{...POLE_PIECE, above: OVER_THE_TUBS}]),
};

export default [carrier, carrierPole, carrierSling];
