/**
 * Sake brewery, tier II: a shingled house with its gable to the door, sake
 * casks stacked beside the door and a rice steamer on its stand outside.
 */
import {house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe} from '../../recipes/types.ts';

const sakeBrewery: BuildingRecipe = {
  key: 'sakeBrewery',
  name: 'Sake brewery',
  size: 1,
  tell: 'gabled shingle roof, stacked sake casks and a rice steamer',
  parts: [
    ...house({
      at: [0.2, 0, -0.5],
      size: [2.6, 2.2],
      height: 2.2,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['slats'],
      roof: 'shingle',
      rise: 1.5,
      eaves: [0.4, 0.45],
      ridge: 'z',
    }),
    // Casks stacked on the ground, beside the door.
    piece('SM_Prop_Sake_Barrel_Stack_01', [-1.2, 0, 1.45]),
    // The rice steamer on its stand, in front of the other corner.
    piece('SM_Prop_Kettle_Stand_01', [1.2, 0, 1.25]),
    piece('SM_Prop_Steam_Pot_01', [1.2, 0.23, 1.25]),
    piece('SM_Prop_Bucket_01', [-0.1, 0, 1.4]),
  ],
};

export default sakeBrewery;
