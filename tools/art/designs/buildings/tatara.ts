/**
 * The tatara. The long furnace burns in the open in front of the smelters'
 * hall, so the roof never hides it from the game camera. A treadle bellows
 * lies along each side and blows into it through a row of pipes. The hall
 * carries a raised smoke vent on its ridge. Iron sand waits to the west,
 * charcoal to the east.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Surface, Vec3} from '../../recipes/types.ts';

/** Middle of the furnace, north to south. */
const HEARTH_Z = 1.35;
const BED = 0.16;
const FURNACE_SCALE = 1.25;

/** The top of the charge, just under the furnace's rim. */
const CHARGE = 1.4;

/**
 * The tongues of the fire, crowded into one ragged blaze: [east,
 * north-south] from the middle of the hearth, then width, height and lean.
 */
const FLAMES: readonly [Surface, number, number, number, number, number][] = [
  ['vermilion', -0.1, -0.84, 0.44, 0.34, 12],
  ['straw', 0.14, -0.74, 0.3, 0.3, -14],
  ['vermilion', 0.18, -0.56, 0.4, 0.46, -18],
  ['vermilion', -0.16, -0.44, 0.46, 0.58, 14],
  ['straw', 0.08, -0.34, 0.34, 0.5, -6],
  ['vermilion', 0.14, -0.12, 0.5, 0.42, -16],
  ['straw', -0.14, -0.04, 0.32, 0.4, 16],
  ['vermilion', -0.12, 0.2, 0.48, 0.5, 18],
  ['vermilion', 0.12, 0.34, 0.46, 0.7, -8],
  ['straw', -0.04, 0.46, 0.36, 0.56, 6],
  ['vermilion', -0.18, 0.6, 0.38, 0.38, 20],
  ['straw', 0.16, 0.68, 0.28, 0.34, -18],
  ['vermilion', 0.02, 0.84, 0.46, 0.36, -6],
  ['straw', -0.1, 0.9, 0.24, 0.26, 10],
];

/** Embers over the whole charge, and the fire standing in them. */
function fire(): Part[] {
  return [
    block('box', 'vermilion', [0, CHARGE - 0.04, HEARTH_Z], [0.72, 0.08, 2.1]),
    ...FLAMES.map(([surface, x, along, wide, high, lean]): Part => ({
      block: 'point',
      surface,
      at: [x, CHARGE, HEARTH_Z + along],
      tilt: [0, lean],
      size: [wide, high, wide],
    })),
  ];
}

/** Lumps of charcoal: the pack's gravel, blackened. */
function lumps(at: Vec3, scale: Vec3, turn: number): Part {
  return {
    ...piece('SM_Env_Gravel_Pile_01', at, turn, scale),
    surface: 'charred',
  };
}

/** One side's bellows: a low chest, a rocking treadle and its blast pipes. */
function bellows(side: 1 | -1): Part[] {
  const x = side * 2.05;
  const parts: Part[] = [
    block('box', 'wood', [x, 0, HEARTH_Z], [0.85, 0.5, 2.4]),
    // The log the treadle board rocks on.
    {
      block: 'drum',
      surface: 'cutwood',
      at: [x - 0.42, 0.55, HEARTH_Z],
      tilt: [0, -90],
      size: [0.16, 0.84, 0.16],
    },
    // The two sides rock against each other.
    {
      block: 'box',
      surface: 'earth',
      at: [x, 0.62, HEARTH_Z],
      tilt: [side * 6, 0],
      size: [0.68, 0.09, 2.3],
    },
  ];
  for (const along of [-0.84, -0.28, 0.28, 0.84]) {
    parts.push({
      block: 'drum',
      surface: 'cutwood',
      // Lying from the chest in to the furnace's side.
      at: [side * 1.66, 0.34, HEARTH_Z + along],
      tilt: [0, side * 90],
      size: [0.14, 1.14, 0.14],
    });
  }
  return parts;
}

const tatara: BuildingRecipe = {
  key: 'tatara',
  name: 'Tatara furnace',
  size: 2,
  tell: 'long burning furnace between two bellows',
  parts: [
    // The smelters' hall.
    ...house({
      at: [0, 0, -2.4],
      size: [6.4, 2.4],
      height: 2.4,
      front: ['slats', 'door', 'slats'],
      back: ['plain', 'plain', 'plain'],
      left: ['slats'],
      right: ['slats'],
      roof: 'shingle',
      rise: 1.6,
      eaves: [0.45, 0.4],
    }),
    // The smoke vent, set down into the ridge under a small roof of its own.
    block('box', 'wood', [0, 3.2, -2.4], [2.5, 1.05, 0.85]),
    ...[-0.9, -0.3, 0.3, 0.9].map(x =>
      block('box', 'charred', [x, 3.72, -1.97], [0.42, 0.38, 0.04]),
    ),
    {
      roof: 'shingle',
      at: [0, 4.18, -2.4],
      size: [3.1, 1.45, 0.55],
      gable: 'MI_Wall_Planks_01',
    },

    // The furnace on its clay bed, which runs on to take the slag.
    block('box', 'clay', [0, 0, HEARTH_Z + 0.15], [1.9, BED, 3.4]),
    piece('SM_Prop_Furnace_01', [0, BED, HEARTH_Z], 0, FURNACE_SCALE),
    piece('SM_Prop_Furnace_01_Insert_01', [0, BED, HEARTH_Z], 0, FURNACE_SCALE),
    ...fire(),
    ...bellows(1),
    ...bellows(-1),

    // Black iron sand heaped in a plank bin.
    block('box', 'wood', [-3.3, 0, 0.36], [1.26, 0.28, 0.12]),
    block('box', 'wood', [-3.87, 0, 1.4], [0.12, 0.28, 2.2]),
    block('box', 'wood', [-2.73, 0, 1.4], [0.12, 0.28, 2.2]),
    block('point', 'charred', [-3.3, 0, 0.97], [1.02, 0.6, 1.12]),
    block('point', 'charred', [-3.3, 0, 1.75], [1.02, 0.48, 1.2]),
    block('point', 'charred', [-3.26, 0, 2.5], [0.7, 0.18, 0.72]),
    // Charcoal: bales of it, a loose heap, and a basket ready to tip in.
    piece('SM_Prop_StrawBag_Pile_01', [3.15, 0.06, 0.1], 90, 0.82),
    // Sunk a little: some of the pack's stones start above its pivot.
    lumps([3.2, -0.12, 1.75], [1.15, 2.6, 1.1], 30),
    piece('SM_Prop_Basket_01', [3.0, 0, 2.95], 0, 1.1),
    lumps([3.0, 0.63, 2.95], [0.4, 0.8, 0.42], 0),
  ],
};

export default tatara;
