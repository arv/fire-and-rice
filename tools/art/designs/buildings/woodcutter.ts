/**
 * The woodcutter's yard. The tell is the sawing place out in front: a felled
 * trunk across two trestles with the long saw standing in its cut, and the
 * chopping stump beside it with the axe bitten in and split wood heaped
 * round. Behind them a steep thatched hut, gable to the front, stands on a
 * plank deck with steps up to its door, and an open thatched shed beside it
 * is packed with logs, their pale cut ends to the camera.
 *
 * The pack's own: walls, deck, steps, stilts and shed posts, the trestles'
 * planks, the trunk, stump, axe, split wood, and bucket.
 * Still ours: the thatch (the pack has none), the sawn logs in the shed (its
 * only logs are whole trunks with branches) and the saw (it has none).
 */
import {bare, block, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The hut's middle, and the height of its deck. */
const HUT_X = -1.0;
const HUT_Z = -0.75;
const DECK = 0.36;

/** The pack's plank: 1.7 m long and 0.28 m wide, pivot in its middle. */
const PLANK = 'SM_Gen_Prop_Plank_01';

/** The deck on short pack posts, a porch in front, and steps up to it. */
function deck(): Part[] {
  const parts: Part[] = [];
  for (const x of [HUT_X - 0.85, HUT_X + 0.85]) {
    for (const z of [-1.7, -0.6, 0.5]) {
      parts.push(
        piece('SM_Bld_Wall_Block_Pillar_01', [x, 0, z], 0, [
          0.6,
          (DECK - 0.06) / 1.52,
          0.6,
        ]),
      );
    }
  }
  // Planks laid east to west, from the back wall out over the porch.
  for (let i = 0; i < 9; i++) {
    parts.push(
      piece(
        PLANK,
        [HUT_X, DECK - 0.05, -1.78 + i * 0.285],
        (i % 3) * 0.8,
        [1.18, 0.9, 1.02],
      ),
    );
  }
  // Steps rise towards their pivot, from the south.
  parts.push(
    piece('SM_Bld_Steps_01', [HUT_X, 0, 0.62], 0, [0.75, DECK / 0.51, 0.6]),
  );
  return parts;
}

const hut: Part[] = [
  ...deck(),
  ...house({
    at: [HUT_X, DECK, HUT_Z],
    size: [1.6, 1.9],
    height: 1.85,
    front: ['door'],
    back: ['plain'],
    left: ['slats'],
    right: ['plain'],
    rise: 1.45,
    eaves: [0.3, 0.3],
    ridge: 'z',
  }),
  // A short indigo cloth hung over the door.
  piece(
    'SM_Bld_Awning_01',
    [HUT_X, DECK + 1.75, HUT_Z + 0.97],
    0,
    [0.42, 0.7, 0.35],
  ),
  // The water bucket by the steps.
  piece('SM_Prop_Bucket_02', [HUT_X - 0.7, 0, 1.05], 0, 0.8),
];

/** The shed: posts, a thatch, and logs lying north to south inside. */
const SHED_X = 1.12;
const LOG = 0.3;
const ROWS = [5, 4, 5, 4];

function shed(): Part[] {
  const parts: Part[] = [];
  for (const x of [SHED_X - 0.82, SHED_X + 0.82]) {
    for (const z of [-1.75, -0.35]) {
      parts.push(post(x, z, 1.75, 0, 0.3));
    }
  }
  parts.push({
    roof: 'thatch',
    at: [SHED_X, 1.62, -1.05],
    size: [2.1, 2.05, 0.85],
    gable: 'MI_Wall_Planks_01',
  });
  ROWS.forEach((count, row) => {
    for (let i = 0; i < count; i++) {
      const x = SHED_X + (i - (count - 1) / 2) * LOG;
      const y = LOG / 2 + row * LOG * 0.866;
      const slip = ((row * 3 + i * 5) % 4) * 0.035;
      const back = -1.7 + slip;
      const front = -0.32 + slip;
      parts.push(
        {
          block: 'drum',
          surface: (row + i) % 3 === 0 ? 'earth' : 'wood',
          at: [x, y, back],
          tilt: [90, 0],
          size: [LOG, front - back, LOG],
        },
        {
          block: 'drum',
          surface: 'cutwood',
          at: [x, y, front - 0.005],
          tilt: [90, 0],
          size: [LOG * 0.8, 0.02, LOG * 0.8],
        },
      );
    }
  });
  return parts;
}

/** The sawing place: the trunk on its trestles, east to west. */
const SAW_X = 0.95;
const SAW_Z = 0.95;
const REST = 0.6;

/** A trestle of two pack planks crossed in an X, standing north to south. */
function trestle(x: number): Part[] {
  return [-58, 58].map((lean): Part => ({
    piece: 'SM_Gen_Prop_Plank_01',
    at: [x, 0.36, SAW_Z],
    turn: 90,
    tilt: [0, lean],
    scale: [0.55, 1.2, 0.6],
  }));
}

const sawing: Part[] = [
  ...trestle(SAW_X - 0.55),
  ...trestle(SAW_X + 0.45),
  // The trunk, its branch stub upward, lying in the trestles' forks.
  {
    piece: 'SM_Gen_Env_Log_02',
    at: [SAW_X, REST + 0.14, SAW_Z],
    turn: 90,
    scale: [0.6, 0.6, 0.5],
  },
  // The long saw standing in the cut, its handle up to the south-east.
  {
    block: 'box',
    surface: 'stone',
    at: [SAW_X + 0.12, REST + 0.08, SAW_Z],
    tilt: [-10, 0],
    size: [0.035, 0.42, 0.7],
  },
  {
    block: 'drum',
    surface: 'wood',
    at: [SAW_X + 0.12, REST + 0.42, SAW_Z + 0.28],
    tilt: [55, 0],
    size: [0.07, 0.45, 0.07],
  },
  // Rounds sawn off, waiting to be split.
  block('drum', 'wood', [SAW_X + 0.05, 0, SAW_Z + 0.68], [0.36, 0.3, 0.36]),
  block('drum', 'cutwood', [SAW_X + 0.05, 0.3, SAW_Z + 0.68], [0.3, 0.01, 0.3]),
];

/** The chopping stump with the axe in it, and the split wood. */
const STUMP_X = -0.25;
const STUMP_Z = 1.05;

const chopping: Part[] = [
  piece('SM_Gen_Env_Stump_03', [STUMP_X, 0, STUMP_Z], 0, 0.7),
  // Struck in: the edge down, the handle rising to the east.
  {
    piece: 'SM_Gen_Wep_Axe_01',
    at: [STUMP_X + 0.36, 0.75, STUMP_Z],
    tilt: [0, 115],
    scale: 1.15,
  },
  piece('SM_Prop_Wood_01', [STUMP_X - 0.75, 0, STUMP_Z + 0.65], 15, 1.2),
  piece('SM_Prop_Wood_01', [1.6, 0, 1.75], -20, 1.1),
  // The splitting wedges and the hammer to drive them.
  piece('SM_Prop_Metal_Block_01', [STUMP_X + 0.1, 0, STUMP_Z + 0.5], 30, 0.9),
  {
    piece: 'SM_Prop_Tool_Hammer_01',
    at: [STUMP_X + 0.35, 0.04, STUMP_Z + 0.5],
    turn: 70,
  },
];

const woodcutter: BuildingRecipe = {
  key: 'woodcutter',
  name: 'Woodcutter',
  size: 1,
  tell: 'trunk on trestles with the saw in it, axe in a chopping stump',
  parts: [...hut, ...bare([...shed(), ...sawing, ...chopping])],
};

export default woodcutter;
