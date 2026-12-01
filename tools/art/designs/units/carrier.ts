/**
 * The carrier: a plain settler under a flat straw hat, in three looks.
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

// High enough that the skull stays inside the crown, and the brim clears the
// face.
const HAT: Item = {
  piece: 'SM_Prop_Hat_03',
  on: 'head',
  at: [0, 0.175, 0.01],
  scale: 0.85,
  surface: 'straw',
};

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
    bar('cutwood', [x, -0.34, BACK], [0.045, 0.64, 0.045]),
    bar('cutwood', [x, -0.34, BACK - 0.12], [0.045, 0.045, 0.28]),
  ]),
  ...[-0.2, 0.02, 0.22].map(y =>
    bar('cutwood', [0, y, BACK], [0.4, 0.04, 0.035]),
  ),
  bar('cutwood', [0, -0.34, BACK - 0.25], [0.37, 0.045, 0.04]),
  // A strap over each shoulder and down the chest.
  ...[-0.11, 0.11].flatMap(x => [
    bar('wood', [x, 0.115, -0.02], [0.05, 0.02, 0.3]),
    bar('wood', [x, -0.1, 0.13], [0.05, 0.23, 0.018]),
  ]),
];

const carrier: UnitRecipe = {
  key: 'carrier',
  name: 'Carrier',
  body: WORKER,
  pose: STAND,
  items: [...FRAME, HAT],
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
  items: [POLE_PIECE, HAT],
};

const carrierSling: UnitRecipe = {
  ...carrierPole,
  key: 'carrierSling',
  name: 'Carrier with a slung load',
  items: [{...POLE_PIECE, above: OVER_THE_TUBS}, HAT],
};

export default [carrier, carrierPole, carrierSling];
