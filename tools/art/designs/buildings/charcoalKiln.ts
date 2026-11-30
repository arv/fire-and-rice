/**
 * Charcoal kiln, tier I. A clay mound with a chimney and a stone firing mouth
 * (the tell). The logs it eats wait under a thatch shed beside it, and the
 * charcoal it makes lies in a low heap by the door.
 */
import {block, logStack, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe} from '../../recipes/types.ts';

const charcoalKiln: BuildingRecipe = {
  key: 'charcoalKiln',
  name: 'Charcoal kiln',
  size: 1,
  tell: 'clay kiln mound with a chimney',
  parts: [
    // The kiln itself: a clay dome, its chimney, and the firing mouth.
    block('dome', 'clay', [-0.45, 0, -0.35], [2.7, 1.9, 2.5]),
    block('drum', 'clay', [-0.75, 1.3, -0.95], [0.42, 1.5, 0.42]),
    block('drum', 'charred', [-0.75, 2.78, -0.95], [0.34, 0.1, 0.34]),
    block('box', 'stone', [-0.45, 0, 0.82], [0.95, 0.85, 0.34]),
    block('box', 'charred', [-0.45, 0, 0.9], [0.55, 0.6, 0.24]),

    // The wood shed: four posts and a thatch roof on the east side, with the
    // logs stacked beneath it.
    post(1.0, -1.8, 2.0, 0, 0.3),
    post(1.8, -1.8, 2.0, 0, 0.3),
    post(1.0, 0.0, 2.0, 0, 0.3),
    post(1.8, 0.0, 2.0, 0, 0.3),
    {roof: 'thatch', at: [1.4, 1.75, -0.9], turn: 90, size: [2.1, 1.2, 0.6]},
    ...logStack(1.4, -0.9, 1.5, 3, 0.24, 90),

    // What the burner brings and takes away.
    piece('SM_Prop_StrawBag_01', [-1.55, 0, 1.35], 70, 0.6),
    piece('SM_Prop_Basket_01', [0.9, 0, 1.6]),
    block('dome', 'charred', [1.35, 0, 0.75], [1.2, 0.45, 0.9]),
  ],
};

export default charcoalKiln;
