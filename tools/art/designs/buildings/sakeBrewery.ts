/**
 * Sake brewery, tier II: a tall, narrow white storehouse with its gable to
 * the south, and a low working wing running east from it, so that the two
 * shingle roofs make an L of two heights. In its crook stands a great vat of
 * white mash, with the filled casks in the yard, and by the door hangs the
 * brewer's cedar ball.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The storehouse: its middle from west to east, and its front wall. */
const STORE_X = -0.93;
const FRONT = 0.3;
const STORE = {size: [1.45, 2], z: FRONT - 1, ground: 2, loft: 1.25} as const;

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
    roof: 'shingle',
    ridge: 'z',
    rise: 0.95,
    eaves: [0.2, 0.32],
  });
  return [
    ...ground,
    ...loft,
    // The beam between the floors.
    block(
      'box',
      'wood',
      [STORE_X, STORE.ground - 0.07, FRONT + 0.06],
      [STORE.size[0] + 0.16, 0.14, 0.12],
    ),
  ];
}

/** A short curtain split in three, across the top of the doorway. */
const curtain: Part[] = [
  block('box', 'wood', [STORE_X, 1.55, FRONT + 0.16], [0.82, 0.07, 0.1]),
  ...[-0.25, 0, 0.25].map(dx =>
    block(
      'box',
      'cloth',
      [STORE_X + dx, 1.07, FRONT + 0.19],
      [0.23, 0.5, 0.03],
    ),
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
  const scale = 0.76;
  return [
    piece('SM_Prop_Vat_01', [x, 0, z], 180, scale),
    block('drum', 'cloth', [x, 1.25, z], [1.0, 0.045, 1.0]),
    // Its foot is in the mash and it leans on the rim.
    {
      ...block('drum', 'cutwood', [x - 0.05, 1.15, z], [0.06, 1.0, 0.06]),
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
      at: [0.72, 0, -1.04],
      size: [1.86, 1.2],
      height: 1.85,
      front: ['slats', 'slats'],
      back: ['plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
      roof: 'shingle',
      rise: 0.8,
      // Deep enough that the corner posts stay under the roof.
      eaves: [0.2, 0.35],
    }),
    ...curtain,
    ...cedarBall(-1.58, 0.82),
    // The filled casks, wrapped and stacked for the road.
    piece('SM_Prop_Sake_Barrel_Stack_01', [-1.1, 0, 1.28]),
    piece('SM_Prop_Sake_Barrel_01', [-0.3, 0, 1.68], -15, 0.9),
    ...mashVat(1.12, 1.08),
  ],
};

export default sakeBrewery;
