/**
 * The forester: a small shingled hut, gable to the front, and beside it a
 * tree nursery. Four rows of young conifers step up from seedlings at the
 * front to head height at the back, so the camera sees all of them. In the
 * yard are seedling trays, saplings with balled roots ready to plant out, a
 * water bucket and the spade.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The pack's pine with the lowest branches, about 6.5 m at scale 1. */
const PINE = 'SM_Gen_Env_Tree_Pine_03';
/** How far to sink it, per unit of scale, to hide its bare trunk. */
const TRUNK = 1.5;

/** A young tree: the pine, small, with its branches starting at `ground`. */
function young(
  x: number,
  z: number,
  size: number,
  turn: number,
  ground: number,
): Part {
  return piece(PINE, [x, ground - TRUNK * size, z], turn, size);
}

const SOIL = 0.14;

/** One ridge of tilled soil with trees of one age along it. */
function row(z: number, size: number, xs: readonly number[]): Part[] {
  return [
    block('box', 'mud', [1.07, 0, z], [1.42, SOIL, 0.44]),
    ...xs.map((x, i) => young(x, z, size, i * 105 + z * 40, SOIL)),
  ];
}

/** A sapling dug up, its root ball bound in straw and rope. */
function balled(x: number, z: number, turn: number): Part[] {
  return [
    block('drum', 'straw', [x, 0, z], [0.38, 0.18, 0.38]),
    block('dome', 'straw', [x, 0.18, z], [0.38, 0.11, 0.38]),
    block('drum', 'wood', [x, 0.04, z], [0.4, 0.03, 0.4]),
    block('drum', 'wood', [x, 0.13, z], [0.4, 0.03, 0.4]),
    young(x, z, 0.125, turn, 0.27),
  ];
}

/** A wooden tray of seedlings. */
function tray(x: number, z: number): Part[] {
  const parts: Part[] = [
    piece('SM_Prop_Plant_Pot_01', [x, 0, z], 0, [1.9, 1.4, 1.8]),
  ];
  for (const [i, dx] of [-0.15, 0.15].entries()) {
    for (const dz of [-0.1, 0.11]) {
      parts.push(young(x + dx, z + dz, 0.058, i * 70 + dz * 300, 0.15));
    }
  }
  return parts;
}

const forester: BuildingRecipe = {
  key: 'forester',
  name: 'Forester',
  size: 1,
  tell: 'rows of young trees, stepped from seedlings to head height',
  parts: [
    ...house({
      at: [-0.9, 0, -0.9],
      size: [1.6, 1.6],
      height: 1.8,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['slats'],
      roof: 'shingle',
      rise: 1.0,
      ridge: 'z',
      eaves: [0.25, 0.25],
    }),

    // The nursery, down the east side.
    block('box', 'earth', [1.07, 0, 0], [1.56, 0.05, 3.7]),
    ...row(-1.36, 0.31, [0.7, 1.44]),
    ...row(-0.46, 0.22, [0.6, 1.07, 1.54]),
    ...row(0.44, 0.14, [0.55, 0.9, 1.25, 1.6]),
    ...row(1.34, 0.07, [0.55, 0.9, 1.25, 1.6]),

    // A low post-and-rope fence on its two outer sides.
    piece('SM_Bld_Fence_01', [1.9, 0, 1.9], 90, [0.763, 0.65, 0.8]),
    piece('SM_Bld_Fence_01', [1.9, 0, 0], 90, [0.763, 0.65, 0.8]),
    piece('SM_Bld_Fence_End_01', [1.9, 0, -1.9], 90, [0.763, 0.65, 0.8]),
    piece('SM_Bld_Fence_01', [0.34, 0, 1.9], 0, [0.625, 0.65, 0.8]),

    // The yard in front of the hut.
    ...balled(-1.62, 1.04, 20),
    ...balled(-1.38, 0.5, 150),
    ...tray(-1.38, 1.6),
    ...tray(-0.55, 1.6),
    piece('SM_Prop_Bucket_02', [-0.2, 0, 0.5], 30),
    // The spade, stuck in the ground. Its pivot is 0.34 m above the blade's
    // tip, so this buries about half the blade.
    {piece: 'SM_Gen_Wep_Spade_01', at: [0.04, 0.18, 1.2], tilt: [0, -7]},
  ],
};

export default forester;
