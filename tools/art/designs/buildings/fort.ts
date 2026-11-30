/**
 * The fort: a palisade of stakes around a square, closed gates in the south
 * and a keep on a stone mound. Tier I, so thatch. The watchtower is upgraded
 * into it, and it is upgraded into the castle on the same ground.
 */
import {block, flag, house, palisade, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe} from '../../recipes/types.ts';

const edge = 3.7;

const fort: BuildingRecipe = {
  key: 'fort',
  name: 'Fort',
  size: 2,
  tell: 'palisade, gate and keep on a mound',
  parts: [
    // A palisade of stakes, with the gate gap in the middle of the south.
    ...palisade([-edge, -edge], [edge, -edge], 1.5),
    ...palisade([-edge, -edge], [-edge, edge], 1.5),
    ...palisade([edge, -edge], [edge, edge], 1.5),
    ...palisade([-edge, edge], [-1.3, edge], 1.5),
    ...palisade([1.3, edge], [edge, edge], 1.5),
    // The gate: two shut leaves of planks in the gap, a beam across the
    // posts, and a thatch hood over the top.
    post(-1.15, edge, 2.8, 0, 0.8),
    post(1.15, edge, 2.8, 0, 0.8),
    block('box', 'wood', [-0.63, 0, edge], [1.22, 2.2, 0.18]),
    block('box', 'wood', [0.63, 0, edge], [1.22, 2.2, 0.18]),
    block('box', 'wood', [0, 2.35, edge], [2.9, 0.24, 0.3]),
    {roof: 'thatch', at: [0, 2.65, edge], size: [3, 1.1, 0.5]},
    // The keep, high on a stone mound so it clears the walls.
    block('box', 'stone', [0, 0, -1.2], [5, 1.5, 3.8]),
    block('box', 'stone', [0, 0, -1.2], [5.5, 0.7, 4.3]),
    ...house({
      at: [0, 1.5, -1.2],
      size: [3.9, 2.8],
      height: 2.3,
      front: ['slats', 'door'],
      back: ['plain', 'plain'],
      left: ['slats'],
      right: ['slats'],
      rise: 1.8,
      eaves: [0.55, 0.65],
    }),
    {
      piece: 'SM_Bld_Stairs_02',
      at: [0.4, 0, 1.9],
      scale: [1, 1, 0.65],
      surface: 'wood',
    },
    piece('SM_Prop_Target_01', [2.5, 0, 2], -30),
    piece('SM_Prop_Barrel_01', [-2.6, 0, 2.2]),
    flag(-3.2, 3.2, 4.4),
    flag(3.2, 3.2, 4.4),
    flag(2.9, -3, 5.8),
  ],
};

export default fort;
