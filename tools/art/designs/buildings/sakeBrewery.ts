/**
 * Sake brewery, tier II: a tall, narrow white storehouse with its gable to
 * the south, and a low working wing running east from it, so that the two
 * roofs of the pack's clay tiles make an L of two heights. In its crook
 * stands a great vat of white mash, with a fermenting crock and the
 * filled casks in the yard; the shop curtain hangs over the door, and beside
 * it the brewer's cedar ball.
 *
 * From the pack: the walls, posts, both tiled roofs (`roofKit.ts`, `red`),
 * the curtain, the lamp, the vat, crock, casks and rice bales. Made by our code: the cedar ball, which the pack does not have,
 * the white mash in the vat and the pole stirring it, and the beam between
 * the storehouse's floors.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The storehouse: its middle from west to east, and its front wall. */
const STORE_X = -0.93;
const FRONT = 0.3;
const STORE = {size: [1.45, 2], z: FRONT - 1, ground: 2, loft: 1.25} as const;

/** The working wing east of the storehouse. */
const WING = {x: 0.72, z: -1.04, width: 1.86, depth: 1.2, height: 1.85};

/** The storehouse's two floors, the roof on the upper one. */
function storehouse(): Part[] {
  const ground = house({
    at: [STORE_X, 0, STORE.z],
    size: STORE.size,
    height: STORE.ground,
    front: ['door'],
    back: ['plain'],
    left: ['plain'],
    right: ['plain'],
    rise: 1,
  }).filter(part => !('roof' in part));
  const loft = house({
    at: [STORE_X, STORE.ground, STORE.z],
    size: STORE.size,
    height: STORE.loft,
    front: ['slats'],
    back: ['plain'],
    left: ['plain'],
    right: ['plain'],
    rise: 1,
  }).filter(part => !('roof' in part));
  const top = STORE.ground + STORE.loft;
  const half = STORE.size[0] / 2;
  const run = half + 0.35;
  const rise = 1.25;
  return [
    ...ground,
    ...loft,
    ...tileGable({
      at: [STORE_X, eaveY(top, half, run, rise), STORE.z],
      turn: 90,
      length: STORE.size[1] + 0.7,
      run,
      rise,
      overhang: 0.45,
      colour: 'red',
    }),
    // The beam between the floors.
    block(
      'box',
      'wood',
      [STORE_X, STORE.ground - 0.07, FRONT + 0.06],
      [STORE.size[0] + 0.16, 0.14, 0.12],
    ),
  ];
}

/** The pack's shop curtain on its rod, with its lamps, over the door. */
const curtain: Part[] = [
  piece(
    'SM_Bld_Wall_Shop_Front_02',
    [STORE_X, -0.85, FRONT - 0.62],
    0,
    [0.6, 1, 0.8],
  ),
];

/**
 * The cedar ball that says sake is brewed here. It hangs by a cord from a
 * beam long enough to clear the eaves, so the game camera sees it.
 */
function cedarBall(x: number, z: number): Part[] {
  const middle = 1.35;
  const across = 0.58;
  return [
    block('box', 'wood', [x, 1.9, (FRONT + z) / 2], [0.1, 0.1, z - FRONT]),
    block('box', 'charred', [x, middle, z], [0.04, 0.57, 0.04]),
    block('dome', 'earth', [x, middle, z], [across, across / 2, across]),
    {
      ...block('dome', 'earth', [x, middle, z], [across, across / 2, across]),
      tilt: [180, 0],
    },
  ];
}

/** The open vat, full of mash, with the stirring pole left standing in it. */
function mashVat(x: number, z: number): Part[] {
  const scale = 0.86;
  const rim = 1.69 * scale;
  return [
    piece('SM_Prop_Vat_01', [x, 0, z], 180, scale),
    block('drum', 'cloth', [x, rim - 0.1, z], [1.12, 0.045, 1.12]),
    // Its foot is in the mash and it leans on the rim.
    {
      ...block('drum', 'cutwood', [x - 0.05, rim - 0.2, z], [0.06, 1.1, 0.06]),
      tilt: [0, -38],
    },
  ];
}

const sakeBrewery: BuildingRecipe = {
  key: 'sakeBrewery',
  name: 'Sake brewery',
  size: 1,
  tell: 'L of a tall storehouse and a low wing round a vat of white mash',
  post: {x: 1.12, z: 1.75, face: 180},
  parts: [
    ...storehouse(),
    // The working wing, its west end built into the storehouse.
    ...house({
      at: [WING.x, 0, WING.z],
      size: [WING.width, WING.depth],
      height: WING.height,
      front: ['slats', 'slats'],
      back: ['plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1,
    }).filter(part => !('roof' in part)),
    // Its west end runs into the storehouse's wall.
    ...tileGable({
      at: [
        WING.x + 0.15,
        eaveY(WING.height, WING.depth / 2, WING.depth / 2 + 0.35, 0.8),
        WING.z,
      ],
      length: WING.width + 0.3,
      run: WING.depth / 2 + 0.35,
      rise: 0.8,
      overhang: 0.4,
      ends: [false, true],
      colour: 'red',
    }),
    ...curtain,
    piece('SM_Prop_Lantern_Wall_01', [STORE_X + 0.55, 1.95, FRONT + 0.2]),
    ...cedarBall(-1.58, 0.82),
    // The filled casks, wrapped and stacked for the road.
    piece('SM_Prop_Sake_Barrel_Stack_01', [-1.1, 0, 1.4]),
    piece('SM_Prop_Sake_Barrel_01', [-0.2, 0, 1.72], -15, 0.9),
    // The crock the mash ferments in, and rice for the next brew.
    piece('SM_Prop_Fermentation_Crock_01', [0.0, 0, 0.75], 0, 0.62),
    piece('SM_Prop_StrawBag_01', [1.75, 0.3, -0.05], 90, 0.55),
    ...mashVat(1.12, 1.15),
  ],
};

export default sakeBrewery;
