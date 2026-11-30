/**
 * Tea house, tier III: a small tile-roofed tea room with paper screens at the
 * back of a tea garden. Out in the open, where no roof hides it from the game
 * camera, a red parasol stands over a bench spread with red felt.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Vec3} from '../../recipes/types.ts';

/** The tea room's front wall, and the top of its wooden floor. */
const FRONT = -0.4;
const FLOOR = 0.35;

/** The sliding door's frame is 2.5 by 3 m, pivot bottom left. */
const SCREEN: Vec3 = [2.3 / 2.5, 2.1 / 3, 1];

/** A paper screen: the pack keeps each frame and its paper apart. */
function shoji(name: string, at: Vec3): Part[] {
  return [piece(name, at, 0, SCREEN), piece(`${name}_Glass`, at, 0, SCREEN)];
}

/** A low bench under a red felt cloth that hangs over its front and ends. */
function teaBench(x: number, z: number): Part[] {
  return [
    ...[-0.68, 0.68].flatMap(dx =>
      [-0.24, 0.24].map(dz =>
        block('box', 'wood', [x + dx, 0, z + dz], [0.11, 0.4, 0.11]),
      ),
    ),
    block('box', 'vermilion', [x, 0.38, z], [1.6, 0.08, 0.68]),
    block('box', 'vermilion', [x, 0.2, z + 0.34], [1.6, 0.24, 0.03]),
    block('box', 'vermilion', [x - 0.8, 0.2, z], [0.03, 0.24, 0.68]),
    block('box', 'vermilion', [x + 0.8, 0.2, z], [0.03, 0.24, 0.68]),
  ];
}

/**
 * The tea room's tile roof in two lengths. lib/roof.ts spreads the whole of
 * the tile texture, planks and all, over every 2 m, so one roof longer than
 * about 1.4 m shows a brown stripe. Once that is fixed this can be one roof.
 */
function tiles(): Part[] {
  return [-1.325, 0.025].map(x => ({
    roof: 'tile',
    at: [x, FLOOR + 1.85, -1.05],
    size: [1.35, 1.9, 1],
    gable: 'MI_Wall_Planks_01',
  }));
}

const teaHouse: BuildingRecipe = {
  key: 'teaHouse',
  name: 'Tea house',
  size: 1,
  tell: 'red parasol over a red-felt tea bench',
  parts: [
    // The tea room on a stone footing, its floor running out as a veranda.
    block('box', 'stone', [-0.65, 0, -0.85], [2.5, 0.2, 1.9]),
    block('box', 'wood', [-0.65, 0.2, -0.85], [2.4, 0.15, 1.8]),
    ...house({
      at: [-0.65, FLOOR, -1.05],
      size: [2.3, 1.3],
      height: 2.1,
      front: [],
      back: ['plain', 'plain'],
      left: ['slats'],
      right: ['lattice'],
      rise: 1,
    }).filter(part => !('roof' in part)),
    ...tiles(),
    block('box', 'charred', [-0.65, FLOOR + 0.02, -1.1], [2, 1.7, 1]),
    // Paper screens across the front, one slid back to leave the way in.
    ...shoji('SM_Bld_Sliding_Door_04', [-1.8, FLOOR, FRONT]),
    ...shoji('SM_Bld_Sliding_Door_04_Door_01', [-0.57, FLOOR, FRONT + 0.07]),

    // The way in: stepping stones from the south to a stone at the veranda.
    block('box', 'stone', [0.1, 0, 0.22], [0.62, 0.17, 0.3]),
    block('drum', 'stone', [-0.05, 0, 0.62], [0.46, 0.07, 0.36], 20),
    block('drum', 'stone', [-0.35, 0, 1.05], [0.5, 0.07, 0.38], -15),
    block('drum', 'stone', [-0.2, 0, 1.55], [0.46, 0.07, 0.4], 30),

    // Where guests rinse their hands, and a lantern behind it.
    piece('SM_Prop_Water_Basin_01', [-1.25, 0.05, 1.15], 0, 1.05),
    piece('SM_Prop_Water_Basin_01_Insert_01', [-1.25, 0.05, 1.15], 0, 1.05),
    piece('SM_Env_Rock_Small_10', [-1.55, 0, 1.68], 40, 0.8),
    piece('SM_Prop_Lantern_Stone_01', [-1.7, 0, 0.42], 0, 0.8),

    // The tell: the parasol stands behind the bench, so that from the south
    // its shade falls over the garden behind and the bench stays in view.
    ...teaBench(1.05, 1.32),
    piece('SM_Prop_Tea_Set_01', [0.72, 0.46, 1.32], 90, 1.15),
    piece('SM_Prop_Pillow_01', [1.48, 0.48, 1.32], 8, 0.9),
    block('drum', 'wood', [1.08, 0, 0.74], [0.09, 2.52, 0.09]),
    {
      ...piece('SM_Prop_Umbrella_Top_01', [1.08, 2.06, 0.74], 0, 1.18),
      surface: 'vermilion',
    },

    // A corner of bamboo behind a low fence.
    piece('SM_Bld_Fence_Bamboo_02', [0.78, 0, -1.76], 0, [0.46, 0.85, 0.6]),
    piece('SM_Bld_Fence_Bamboo_02', [1.84, 0, -1.76], -90, [0.55, 0.85, 0.6]),
    piece('SM_Env_Bamboo_Single_03', [1.3, 0, -1.25], 20, 0.85),
    piece('SM_Env_Bamboo_Single_03', [1.45, 0, -0.65], 200, 0.6),
  ],
};

export default teaHouse;
