/**
 * The tatara. Its furnace house is the tall one: a single steep shingle roof,
 * gable to the front, with the smoke leaving through a louvred opening high in
 * that gable. The long furnace burns in the open before it, so the roof never
 * hides it from the game camera. A treadle bellows lies along each side and
 * blows into it through a row of pipes. Iron sand waits to the west,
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

/** The furnace house: middle north to south, and its walls. */
const HOUSE_Z = -2.5;
const HOUSE_WIDTH = 4.8;
const HOUSE_DEPTH = 2.2;
const WALL = 2.4;
/** The great roof: how high, and how far past the walls. */
const RISE = 4.4;
const EAVES = [0.35, 0.65] as const;

/** Where the roof starts, a little below the wall tops. */
const EAVE_Y = WALL - 0.25;
const HALF_SPAN = HOUSE_WIDTH / 2 + EAVES[1];
/** The south edge of the roof, and the gable wall set back under it. */
const ROOF_FRONT = HOUSE_Z + HOUSE_DEPTH / 2 + EAVES[0];
const GABLE_Z = ROOF_FRONT - 0.3;
/** The foot of the smoke opening. */
const SMOKE_FOOT = 4.05;

/**
 * Boards along both edges of the front gable, which run on past the ridge
 * and cross there.
 */
function crossedBoards(): Part[] {
  const lean = (Math.atan2(HALF_SPAN, RISE) * 180) / Math.PI;
  const length = Math.hypot(HALF_SPAN, RISE) + 0.75;
  return ([1, -1] as const).map(side => ({
    block: 'box',
    surface: 'wood',
    // Each side a hair apart, so they do not flicker where they cross.
    at: [side * HALF_SPAN, EAVE_Y + 0.08, ROOF_FRONT + 0.03 + side * 0.012],
    tilt: [0, side * lean],
    size: [0.2, length, 0.1],
  }));
}

/**
 * The smoke's way out: a louvred opening high in the front gable, with the
 * fire's glow showing through it.
 */
function smokeGable(): Part[] {
  const wide = 1.7;
  const high = 1.65;
  return [
    // A flattened point makes a triangle on the gable wall.
    block(
      'point',
      'vermilion',
      [0, SMOKE_FOOT, GABLE_Z + 0.03],
      [wide, high, 0.12],
    ),
    ...[0.28, 0.68, 1.08].map(up =>
      block(
        'box',
        'charred',
        [0, SMOKE_FOOT + up, GABLE_Z + 0.11],
        [wide * (1 - up / high), 0.17, 0.08],
      ),
    ),
    // The beam it stands on.
    block(
      'box',
      'wood',
      [0, SMOKE_FOOT - 0.16, GABLE_Z + 0.05],
      [2.35, 0.18, 0.14],
    ),
  ];
}

function furnaceHouse(): Part[] {
  return [
    ...house({
      at: [0, 0, HOUSE_Z],
      size: [HOUSE_WIDTH, HOUSE_DEPTH],
      height: WALL,
      front: ['slats', 'door', 'slats'],
      back: ['plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
      roof: 'shingle',
      rise: RISE,
      eaves: EAVES,
      ridge: 'z',
    }),
    // The tie beam and king post that carry the tall gable.
    block('box', 'wood', [0, WALL - 0.12, GABLE_Z + 0.12], [5.3, 0.22, 0.14]),
    block(
      'box',
      'wood',
      [0, WALL + 0.1, GABLE_Z + 0.07],
      [0.18, SMOKE_FOOT - WALL - 0.26, 0.1],
    ),
    ...smokeGable(),
    ...crossedBoards(),
  ];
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
  tell: 'towering steep roof over a burning furnace between two bellows',
  post: {x: 0, z: 2.3, face: 180},
  smoke: [0, SMOKE_FOOT + 0.5, GABLE_Z + 0.25],
  parts: [
    ...furnaceHouse(),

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
