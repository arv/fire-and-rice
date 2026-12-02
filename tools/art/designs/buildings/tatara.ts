/**
 * The tatara, the tallest of the iron workshops. Its furnace house stands at
 * the back under one steep roof of the pack's brown tiles, gable to the front,
 * with the smoke leaving through a louvred opening high in that gable and the
 * glow showing through the slats. The house's front is one wide open frame,
 * dark inside. The long furnace burns in the open before it, so the roof
 * never hides it from the game camera, with a treadle bellows along each side
 * blowing into it through a row of bamboo pipes. Iron sand waits in a plank
 * bin to the west, charcoal to the east.
 *
 * Still made by our code, because the pack has nothing for them: the fire and
 * its glow, the clay bed under the furnace and the bellows' chests and boards.
 */
import {block, darkRoom, piece} from '../../recipes/kit.ts';
import {
  charcoal,
  charcoalBasket,
  flames,
  ridgeY,
  tiledHouse,
  waterBucket,
} from '../../recipes/kitCrafts.ts';
import type {Flame} from '../../recipes/kitCrafts.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** Middle of the furnace, north to south. */
const HEARTH_Z = 1.75;
const BED = 0.16;
const FURNACE_SCALE = 1.25;
/** The top of the charge, just under the furnace's rim. */
const CHARGE = 1.4;

/** The fire crowded along the charge: one ragged blaze. */
const FIRE: readonly Flame[] = [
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

/** The furnace house: its middle north to south, size and walls. */
const HOUSE_Z = -2;
const WIDTH = 4.6;
const DEPTH = 3;
const WALL = 2.8;
/** The roof: each slope's reach from the ridge, and the ridge's height over
 * the eaves. Steeper than the pack's own slope by about a third. */
const RUN = 2.7;
const RISE = 3.2;
const ALONG = 0.5;
const RIDGE = ridgeY(WALL, WIDTH / 2, RUN, RISE);
/** The face of the front gable. */
const GABLE_Z = HOUSE_Z + DEPTH / 2 + ALONG;
/** The middle of the smoke opening. */
const SMOKE_Y = RIDGE - 1.25;

/** The smoke's way out: a slatted panel high in the gable, lit from behind. */
function smokeOpening(): Part[] {
  return [
    block('box', 'vermilion', [0, SMOKE_Y - 0.6, GABLE_Z], [1.3, 1.2, 0.05]),
    piece(
      'SM_Bld_Wall_Block_Window_Half_01',
      [-0.78, SMOKE_Y - 0.72, GABLE_Z + 0.02],
      0,
      [1.25, 0.95, 0.5],
    ),
  ];
}

function furnaceHouse(): Part[] {
  return [
    ...tiledHouse(
      {
        at: [0, 0, HOUSE_Z],
        size: [WIDTH, DEPTH],
        height: WALL,
        front: [],
        back: ['plain', 'slats'],
        left: ['slats'],
        right: ['plain'],
        ridge: 'z',
      },
      {run: RUN, rise: RISE, along: ALONG, overhang: 0.9},
    ),
    // The front is one wide open frame, the dark of the house behind it.
    piece('SM_Bld_Sliding_Door_01', [-WIDTH / 2, 0, HOUSE_Z + DEPTH / 2], 0, [
      WIDTH / 3.75,
      WALL / 3.014,
      1,
    ]),
    darkRoom([0, 0.02, HOUSE_Z], [WIDTH - 0.4, WALL - 0.3, DEPTH - 0.4]),
    ...smokeOpening(),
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
    // The treadle: a board of the pack's dark planks laid over the log.
    {
      piece: 'SM_Bld_Wall_Block_01',
      at: [x - 0.36, 0.7, HEARTH_Z + 1.15],
      turn: 90,
      tilt: [90 - side * 6, 0],
      scale: [0.92, 0.48, 0.4],
    },
  ];
  for (const along of [-0.84, -0.28, 0.28, 0.84]) {
    // The pack's bamboo pole, lying from the chest in to the furnace's side.
    parts.push({
      piece: 'SM_Prop_Pole_01',
      at: [side * 1.62, 0.36, HEARTH_Z + along],
      turn: 0,
      tilt: [0, side * 90],
      scale: [1.4, 0.22, 1.4],
    });
  }
  return parts;
}

/** Black iron sand heaped in a bin of the pack's dark planks. */
function sandBin(x: number, z: number): Part[] {
  const board = (at: [number, number], turn: number, length: number): Part =>
    piece('SM_Bld_Wall_Block_01', [at[0], 0, at[1]], turn, [
      length / 2.5,
      0.22,
      0.5,
    ]);
  return [
    board([x - 0.65, z - 1.1], 0, 1.3),
    board([x - 0.65, z + 1.1], 0, 1.3),
    board([x - 0.65, z - 1.1], -90, 2.2),
    board([x + 0.65, z + 1.1], 90, 2.2),
    // The pack has no fine sand: heaps of our own.
    block('point', 'charred', [x, 0, z - 0.5], [1.05, 0.62, 1.1]),
    block('point', 'charred', [x, 0, z + 0.35], [1.05, 0.5, 1.2]),
    block('point', 'charred', [x + 0.05, 0, z + 0.95], [0.8, 0.22, 0.6]),
  ];
}

const tatara: BuildingRecipe = {
  key: 'tatara',
  name: 'Tatara furnace',
  size: 2,
  tell: 'towering brown-tiled furnace house over a burning furnace between two bellows',
  post: {x: 0, z: HEARTH_Z + 0.95, face: 180},
  smoke: [0, SMOKE_Y + 0.3, GABLE_Z + 0.25],
  parts: [
    ...furnaceHouse(),

    // The furnace on its clay bed, which runs on to take the slag.
    block('box', 'clay', [0, 0, HEARTH_Z + 0.15], [1.9, BED, 3.4]),
    piece('SM_Prop_Furnace_01', [0, BED, HEARTH_Z], 0, FURNACE_SCALE),
    piece('SM_Prop_Furnace_01_Insert_01', [0, BED, HEARTH_Z], 0, FURNACE_SCALE),
    block('box', 'vermilion', [0, CHARGE - 0.04, HEARTH_Z], [0.72, 0.08, 2.1]),
    ...flames([0, CHARGE, HEARTH_Z], FIRE),
    ...bellows(1),
    ...bellows(-1),

    ...sandBin(-3.25, 1.6),
    // Charcoal: bales of it, a basket ready to tip in, and a heap.
    piece('SM_Prop_StrawBag_Pile_01', [3.15, 0.06, 0.5], 90, 0.82),
    ...charcoalBasket(3.05, 2.85, 1.1),
    charcoal([3.3, -0.12, 1.95], [1.15, 2.6, 1.1], 30),
    // Water against sparks, and wood to start the fire.
    ...waterBucket(-2.95, 3.35, 20),
    piece('SM_Prop_Wood_01', [-2.0, 0, -0.05], 10),
  ],
};

export default tatara;
