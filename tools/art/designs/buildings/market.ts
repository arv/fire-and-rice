/**
 * The market: a long storehouse with an open front, two cloth-roofed stalls
 * in front of it and a parasol at its east corner. The tell is the cloth.
 */
import {house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** A stall: a counter under a sloping cloth on two poles. */
function stall(x: number, z: number, cloth: 'vermilion' | 'cloth'): Part[] {
  return [
    // The counter's pivot is at one corner, and the produce is modelled
    // where it lies on it, so both go in the same place.
    piece('SM_Prop_Market_Stand_01', [x - 1.25, 0.07, z - 0.4]),
    piece('SM_Prop_Market_Stand_01_Insert_01', [x - 1.25, 0.07, z - 0.4]),
    post(x - 1.2, z - 0.55, 2.2, 0, 0.25),
    post(x + 1.2, z - 0.55, 2.2, 0, 0.25),
    post(x - 1.2, z + 0.6, 1.8, 0, 0.25),
    post(x + 1.2, z + 0.6, 1.8, 0, 0.25),
    {
      block: 'box',
      surface: cloth,
      at: [x, 2, z],
      tilt: [18, 0],
      size: [2.75, 0.08, 1.6],
    },
  ];
}

const market: BuildingRecipe = {
  key: 'market',
  name: 'Market',
  size: 2,
  tell: 'cloth-roofed stalls and a parasol',
  parts: [
    // A lower thatch than before: the stalls and parasol read first from
    // the game camera, and the storehouse behind them is a backdrop.
    ...house({
      at: [0, 0, -2.2],
      size: [5.6, 2.6],
      height: 2,
      front: [],
      back: ['plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.3,
    }),
    piece('SM_Prop_StrawBag_Pile_01', [-1.5, 0, -2.4], 0, 0.8),
    piece('SM_Prop_Barrel_01', [0.7, 0, -2.5]),
    piece('SM_Prop_Barrel_02', [1.6, 0, -2.2]),
    ...stall(-2.1, 1.1, 'vermilion'),
    ...stall(1.2, 2.4, 'cloth'),
    piece('SM_Prop_Umbrella_01', [2.7, 1.25, -0.1], 0, 1.4),
    post(2.7, -0.1, 1.9, 0, 0.18),
    piece('SM_Prop_Bench_03', [2.6, 0, -0.1], 90, 0.8),
    piece('SM_Prop_Basket_01', [-3.3, 0, 2.8]),
    piece('SM_Prop_Basket_02', [-2.5, 0, 3.0], 0, 1.3),
    piece('SM_Prop_Sign_01', [-0.4, 0, 3.4]),
  ],
};

export default market;
