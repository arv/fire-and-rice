/**
 * Sake brewery, tier II: a white-walled storehouse across the back with a
 * steam vent on its shingle ridge. In the yard stand a great vat of white
 * mash and the filled casks, and by the door hangs the brewer's cedar ball.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** Where the front wall stands, north to south. */
const FRONT = -0.25;

/** A raised vent on the ridge, to let out the steam from the rice. */
const vent: Part[] = [
  block('box', 'wood', [-0.55, 3.0, -0.95], [1.15, 0.76, 0.5]),
  ...[-0.9, -0.65, -0.4, -0.15].map(x =>
    block('box', 'charred', [x, 3.34, -0.69], [0.13, 0.24, 0.03]),
  ),
  {
    roof: 'shingle',
    at: [-0.55, 3.6, -0.95],
    size: [1.45, 0.9, 0.34],
    gable: 'MI_Wall_Planks_01',
  },
];

/** A short curtain split in three, across the top of the doorway. */
const curtain: Part[] = [
  block('box', 'wood', [0, 1.86, FRONT + 0.16], [1.0, 0.07, 0.1]),
  ...[-0.31, 0, 0.31].map(x =>
    block('box', 'cloth', [x, 1.28, FRONT + 0.19], [0.28, 0.6, 0.03]),
  ),
];

/**
 * The cedar ball that says sake is brewed here. It hangs by a cord from a
 * beam long enough to clear the eaves, so the game camera sees it.
 */
function cedarBall(x: number, z: number): Part[] {
  const middle = 1.62;
  const across = 0.62;
  return [
    block('box', 'wood', [x, 2.02, (FRONT + z) / 2], [0.1, 0.1, z - FRONT]),
    block('box', 'charred', [x, middle, z], [0.04, 0.42, 0.04]),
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
  tell: 'great vat of white mash, stacked casks and a cedar ball',
  parts: [
    ...house({
      at: [0, 0, FRONT - 0.7],
      size: [3.2, 1.4],
      height: 2.4,
      front: ['slats', 'door', 'slats'],
      back: ['plain', 'plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
      roof: 'shingle',
      rise: 1.15,
      // Deep enough that the corner posts stay under the roof.
      eaves: [0.3, 0.35],
    }),
    ...vent,
    ...curtain,
    ...cedarBall(-0.72, 0.62),
    // The filled casks, wrapped and stacked for the road.
    piece('SM_Prop_Sake_Barrel_Stack_01', [-1.1, 0, 1.28]),
    piece('SM_Prop_Sake_Barrel_01', [-0.3, 0, 1.68], -15, 0.9),
    ...mashVat(1.12, 1.08),
  ],
};

export default sakeBrewery;
