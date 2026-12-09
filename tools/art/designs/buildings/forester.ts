/**
 * The forester: the saplings are the feature. Down the east side is the
 * nursery, rows of young pines stepped from seedlings at the front to head
 * height at the back inside a low rope fence, so the camera sees every row.
 * The hut is narrow under a steep roof of the pack's brown tiles (tier II),
 * its gable to the front so it hides neither the rows nor the yard. In front
 * are seedling pots and saplings with balled roots ready to plant out, the
 * water yoke, and the rake, hoe and spade by the door.
 *
 * The pack's own: walls, tiles, fence, the trees, pots, baskets, yoke and
 * tools. Still ours: the tilled ridges and the straw round the root balls
 * (the pack has neither).
 */
import {bare, block, house, piece} from '../../recipes/kit.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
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

/** A sapling dug up, its root ball bound in straw, in a flat basket. */
function balled(x: number, z: number, turn: number): Part[] {
  return [
    piece('SM_Prop_Basket_02', [x, 0, z], turn, 0.8),
    block('dome', 'straw', [x, 0.1, z], [0.34, 0.16, 0.34]),
    young(x, z, 0.13, turn, 0.22),
  ];
}

/** A pot of seedlings. */
function pot(x: number, z: number, turn: number): Part[] {
  return [
    piece('SM_Prop_Plant_Pot_02', [x, 0, z], turn, 1.1),
    young(x - 0.07, z, 0.05, turn, 0.12),
    young(x + 0.08, z + 0.05, 0.045, turn + 90, 0.12),
  ];
}

/**
 * The hut's middle, its walls' half width and their height. It is narrow,
 * with a steep roof whose gable faces the camera, so the nursery and the
 * yard stay in sight.
 */
const HUT_X = -1.0;
const HUT_Z = -1.0;
const HALF = 0.68;
const DEPTH = 1.85;
const WALL = 2.0;
const RUN = HALF + 0.36;
const RISE = 1.35;
const FRONT = HUT_Z + DEPTH / 2;

const hut: Part[] = [
  ...house({
    at: [HUT_X, 0, HUT_Z],
    size: [HALF * 2, DEPTH],
    height: WALL,
    front: ['door'],
    back: ['plain'],
    left: ['plain'],
    right: ['slats'],
    rise: 1,
  }).filter(part => !('roof' in part)),
  ...tileGable({
    at: [HUT_X, eaveY(WALL, HALF, RUN, RISE), HUT_Z],
    turn: 90,
    length: DEPTH + 0.5,
    run: RUN,
    rise: RISE,
    overhang: 0.25,
    colour: 'red',
  }),
  // The pack's sliding door, pushed half open.
  ...['', '_Glass'].map(paper =>
    piece(
      `SM_Bld_Sliding_Door_Single_01${paper}`,
      [HUT_X - HALF + 0.05, 0, FRONT + 0.02],
      0,
      [0.42, 0.72, 1],
    ),
  ),
  ...bare([
    // Tools leaning on the front wall, east of the door.
    {
      piece: 'SM_Prop_Rake_01',
      at: [HUT_X + 0.45, 1.02, FRONT + 0.2],
      tilt: [-12, 0],
    },
    {
      piece: 'SM_Gen_Wep_Spade_01',
      at: [HUT_X + 0.68, 0.34, FRONT + 0.14],
      tilt: [-10, 4],
    },
    // The water yoke set down in front of the door.
    piece('SM_Prop_Bucket_Carrying_01', [HUT_X - 0.15, 0, FRONT + 0.5], 0, 0.6),
  ]),
];

const nursery: Part[] = [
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
];

/** What is set out in the yard in front of the hut. */
const yard: Part[] = [
  ...balled(-1.6, 0.85, 20),
  ...balled(-1.55, 1.45, 150),
  ...pot(-0.95, 1.55, 0),
  ...pot(-0.5, 1.6, 40),
  ...pot(-0.7, 1.15, 80),
  // The hoe dropped by the pots.
  piece('SM_Prop_Tool_Hoe_01', [-0.05, 0, 1.2], 30, 1.3),
];

const forester: BuildingRecipe = {
  key: 'forester',
  name: 'Forester',
  size: 1,
  tell: 'tiled hut among young trees, rows of seedlings stepped to the back',
  parts: [...hut, ...nursery, ...bare(yard)],
};

export default forester;
