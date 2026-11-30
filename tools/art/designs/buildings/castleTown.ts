/**
 * Castle town, tier III: a shopping street. Four tile-roofed shops line a
 * road that runs in from the south, and a two-storey merchant house closes
 * its far end. The street runs away from the camera so that it stays open to
 * view, and neighbouring roofs turn their ridges crosswise so the cluster
 * does not read as one big roof.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {HouseSpec} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** A tile-roofed shop. Its door is in whichever side faces the street. */
function shop(spec: Omit<HouseSpec, 'roof' | 'back'>): Part[] {
  return house({...spec, back: ['plain'], roof: 'tile'});
}

/** The two-storey house of the town's leading merchant. */
function merchantHouse(): Part[] {
  return [
    ...house({
      at: [0, 0, -4.1],
      size: [7, 2.8],
      height: 2.8,
      front: ['lattice', 'door', 'lattice'],
      back: ['plain', 'plain', 'plain'],
      left: ['slats'],
      right: ['slats'],
      roof: 'tile',
      rise: 1.6,
      eaves: [0.5, 0.45],
    }),
    // Its upper room, rising through the lower roof.
    ...house({
      at: [0, 3.15, -4.1],
      size: [4.2, 1.8],
      height: 1.9,
      front: ['lattice', 'lattice'],
      back: ['plain', 'plain'],
      left: ['lattice'],
      right: ['lattice'],
      roof: 'tile',
      rise: 1.3,
      eaves: [0.5, 0.5],
    }),
    // Its goods under a patterned awning on two poles: the bright spot at the
    // end of the street.
    piece('SM_Bld_Awning_02', [0, 0, -2.65], 0, [1.3, 1, 1]),
    piece('SM_Prop_Shelf_03', [0, 0, -2], 0, 0.9),
    piece('SM_Prop_Shelf_03_Insert_01', [0, 0, -2], 0, 0.9),
  ];
}

const castleTown: BuildingRecipe = {
  key: 'castleTown',
  name: 'Castle town',
  size: 3,
  tell: 'a street of tile-roofed shops with indigo awnings',
  parts: [
    // The road, of beaten earth.
    block('box', 'clay', [0, 0, 1.7], [3.3, 0.04, 8.5]),
    ...merchantHouse(),

    // West side of the street, back then front.
    ...shop({
      at: [-3.5, 0, -0.45],
      size: [3.5, 2.6],
      height: 2.5,
      front: ['slats'],
      left: ['plain'],
      right: ['door'],
      rise: 1.4,
      ridge: 'z',
      eaves: [0.3, 0.45],
    }),
    ...shop({
      at: [-3.5, 0, 3.2],
      size: [3.5, 2.8],
      height: 2.7,
      front: ['lattice'],
      left: ['plain'],
      right: ['door'],
      rise: 1.5,
      eaves: [0.3, 0.45],
    }),
    // East side.
    ...shop({
      at: [3.5, 0, -0.45],
      size: [3.5, 2.6],
      height: 2.7,
      front: ['lattice'],
      left: ['door'],
      right: ['plain'],
      rise: 1.5,
      eaves: [0.3, 0.45],
    }),
    ...shop({
      at: [3.5, 0, 3.2],
      size: [3.5, 2.8],
      height: 2.5,
      front: ['slats'],
      left: ['door'],
      right: ['plain'],
      rise: 1.4,
      ridge: 'z',
      eaves: [0.3, 0.45],
    }),

    // Awnings over the street, each on a shop wall.
    piece('SM_Bld_Awning_01', [-1.68, 2.05, -0.45], 90),
    piece('SM_Bld_Awning_03', [-1.68, 2.05, 3.2], 90, 0.95),
    piece('SM_Bld_Awning_03', [1.68, 2.05, -0.45], -90, 0.95),
    piece('SM_Bld_Awning_01', [1.68, 2.05, 3.2], -90),
    // And over the two fronts that face the way in.
    piece('SM_Bld_Awning_01', [-3.5, 2.05, 4.66], 0, [1.25, 1, 1]),
    piece('SM_Bld_Awning_01', [3.5, 2.05, 4.66], 0, [1.25, 1, 1]),

    // Standing lanterns either side of the way in.
    piece('SM_Prop_Lantern_Post_04', [-1.35, 0.03, 5.55]),
    piece('SM_Prop_Lantern_Post_04', [1.35, 0.03, 5.55]),

    // Wares set out along the walls.
    piece('SM_Prop_Barrel_01', [-4.7, 0, 5.2]),
    piece('SM_Prop_Barrel_02', [-3.9, 0, 5.25]),
    piece('SM_Prop_Basket_01', [-2.9, 0, 5.2], 0, 1.3),
    piece('SM_Prop_Basket_02', [-2.2, 0, 5.15], 0, 1.3),
    piece('SM_Prop_StrawBag_Pile_01', [4.3, 0, 5.25], 0, 0.7),
    piece('SM_Prop_Pot_03', [2.8, 0, 5.2]),
    piece('SM_Prop_Vase_06', [2.2, 0, 5.15]),
    piece('SM_Prop_Barrel_02', [-1.3, 0, 0.5], 0, 0.8),
    piece('SM_Prop_Basket_02', [1.2, 0, -1.2], 0, 1.4),

    // Stores in the back corners.
    piece('SM_Prop_StrawBag_Pile_01', [-4.9, 0, -3.9], 90, 0.9),
    piece('SM_Prop_Barrel_01', [4.7, 0, -3.5]),
    piece('SM_Prop_Barrel_02', [5.2, 0, -4.4]),
    piece('SM_Prop_Barrel_01', [4.7, 0, -5.2]),
  ],
};

export default castleTown;
