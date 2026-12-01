/**
 * The woodcutter's yard: a narrow thatched hut that shows its gable to the
 * front, and a chopping stump. No logs or axe lie about: the logs waiting
 * here are the game's goods at the door.
 */
import {house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe} from '../../recipes/types.ts';

/** Where the chopping stump stands. */
const STUMP_X = 0.3;
const STUMP_Z = 1.2;

const woodcutter: BuildingRecipe = {
  key: 'woodcutter',
  name: 'Woodcutter',
  size: 1,
  tell: 'a narrow hut with a chopping stump beside it',
  parts: [
    ...house({
      at: [-0.95, 0, -0.75],
      size: [1.5, 2],
      height: 1.9,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['slats'],
      rise: 1.15,
      eaves: [0.2, 0.25],
      ridge: 'z',
    }),
    piece('SM_Gen_Env_Stump_03', [STUMP_X, 0, STUMP_Z], 0, 0.75),
  ],
};

export default woodcutter;
