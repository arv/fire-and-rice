/**
 * One building two ways, for Erik to judge before the rest are restyled:
 * the woodcutter as the pack looks untouched, and in the painted style.
 */
import {block, house, logStack, piece, post} from './kit.ts';
import type {BuildingRecipe, Part} from './types.ts';

/** Pack pieces only, in the pack's own colors and tiled roof. */
const packWoodcutter: BuildingRecipe = {
  key: 'woodcutterPack',
  name: 'Woodcutter, pack untouched',
  size: 1,
  tell: 'wood bundles and axe',
  parts: [
    ...house({
      at: [-0.4, 0, -0.5],
      size: [2.3, 1.8],
      height: 2,
      front: ['door'],
      back: ['plain'],
      left: ['window'],
      right: ['window'],
      rise: 0,
    }).filter(part => !('roof' in part)),
    // The pack's own roof slopes, back to back.
    piece('SM_Bld_Roof_01', [-1.77, 1.75, 0.72], 0, [1.1, 0.56, 0.5]),
    piece('SM_Bld_Roof_01', [0.97, 1.75, -1.72], 180, [1.1, 0.56, 0.5]),
    piece('SM_Bld_Roof_Trim_Top_01', [-1.77, 2.9, -0.5], 0, [1.1, 1, 1]),
    ...[0, 1, 2].map(i =>
      piece('SM_Prop_Wood_01', [-1.35 + i * 0.75, 0, 1.25], 0, 0.95),
    ),
    ...[0, 1].map(i =>
      piece('SM_Prop_Wood_01', [-1 + i * 0.75, 0.38, 1.25], 0, 0.95),
    ),
    piece('SM_Prop_Barrel_02', [1.35, 0, -1.2]),
    block('drum', 'wood', [1.2, 0, 0.7], [0.55, 0.45, 0.55]),
    {piece: 'SM_Gen_Wep_Axe_01', at: [1.53, 0.82, 0.7], tilt: [0, 135]},
  ],
};

/**
 * A stack with its pale cut ends toward the camera: logs lying north to
 * south, centred on x and z.
 */
function endOnStack(
  x: number,
  z: number,
  length: number,
  rows: number,
): Part[] {
  const logs = logStack(x, z, length, rows, 0.3, -90);
  return [
    ...logs,
    ...logs.map((log): Part => ({
      ...log,
      surface: 'cutwood',
      at: [log.at[0], log.at[1], log.at[2] + 0.012],
      size: [0.23, 0.015, 0.23],
    })),
  ];
}

/**
 * The painted woodcutter, shaped round its work: a steep little house on a
 * plank deck with its gable to the front, an open saw shed leaning beside
 * it with a trunk on the trestles, the cut logs stacked in front, and the
 * axe left in the block.
 */
const paintedWoodcutter: BuildingRecipe = {
  key: 'woodcutterPainted',
  name: 'Woodcutter, painted style',
  size: 1,
  tell: 'saw shed, log stack and axe in the block',
  parts: [
    // The deck on its stubs, and a step up to the door.
    ...[-1.65, -0.8, 0.05].flatMap(x =>
      [-1.65, -0.7, 0.2].map(z =>
        block('box', 'earth', [x, 0, z], [0.16, 0.3, 0.16]),
      ),
    ),
    block('box', 'wood', [-0.8, 0.28, -0.72], [1.95, 0.13, 2.1]),
    block('box', 'wood', [-0.8, 0, 0.5], [0.75, 0.16, 0.34]),
    ...house({
      at: [-0.8, 0.4, -0.85],
      size: [1.5, 1.5],
      height: 1.3,
      front: ['door'],
      back: ['plain'],
      left: ['slats'],
      right: ['plain'],
      rise: 0,
    }).filter(part => !('roof' in part)),
    // The great thatch, low at the eaves, its gable to the door.
    {
      roof: 'thatch',
      swept: true,
      at: [-0.8, 1.42, -0.8],
      turn: 90,
      size: [1.95, 2.25, 1.45],
    },
    // The owner's cloth over the door.
    block('box', 'wood', [-0.8, 1.5, 0.02], [0.9, 0.07, 0.07]),
    {
      block: 'box',
      surface: 'vermilion',
      at: [-0.8, 1.14, 0.03],
      size: [0.72, 0.36, 0.04],
    },
    // The saw shed: four posts under a one-sided shingle roof.
    post(0.55, -1.6, 1.75, 0, 0.32),
    post(1.7, -1.6, 1.4, 0, 0.32),
    post(0.55, -0.35, 1.75, 0, 0.32),
    post(1.7, -0.35, 1.4, 0, 0.32),
    ...Array.from({length: 5}, (_, i): Part => ({
      block: 'box',
      surface: i % 2 ? 'straw' : 'cutwood',
      at: [0.4 + i * 0.34, 1.86 - i * 0.1 + (i % 2) * 0.03, -0.97],
      tilt: [0, -16],
      size: [0.4, 0.07, 1.7],
    })),
    block('box', 'earth', [0.42, 1.93, -0.97], [0.12, 0.13, 1.9]),
    // A trunk on two trestles.
    block('box', 'earth', [0.8, 0, -0.95], [0.14, 0.45, 0.5]),
    block('box', 'earth', [1.5, 0, -0.95], [0.14, 0.45, 0.5]),
    {
      block: 'drum',
      surface: 'wood',
      at: [1.85, 0.6, -0.95],
      tilt: [0, 90],
      size: [0.34, 1.45, 0.34],
    },
    {
      block: 'drum',
      surface: 'cutwood',
      at: [1.865, 0.6, -0.95],
      tilt: [0, 90],
      size: [0.28, 0.015, 0.28],
    },
    // The stack, and the block with the axe bitten into it, edge down.
    ...endOnStack(-1.2, 1.2, 1.15, 3),
    block('drum', 'earth', [0.85, 0, 0.95], [0.62, 0.46, 0.62]),
    block('drum', 'cutwood', [0.85, 0.46, 0.95], [0.54, 0.02, 0.54]),
    {piece: 'SM_Gen_Wep_Axe_01', at: [1.18, 0.84, 0.95], tilt: [0, 135]},
    ...[0, 1, 2, 3, 4].map(i =>
      block(
        'box',
        'cutwood',
        [0.25 + ((i * 37) % 13) * 0.09, 0, 1.45 + ((i * 17) % 5) * 0.09],
        [0.2, 0.05, 0.08],
        i * 67,
      ),
    ),
    {flag: true, at: [1.82, 0, 0.1], height: 2.1},
    // The pack's own dressing, as its store scenes are crowded with it:
    // growth round the back and sides, rocks, and a bucket by the step.
    piece('SM_Env_Bush_01', [-2.15, -0.1, -1.55], 20, 0.3),
    piece('SM_Env_Bush_02', [0.1, -0.1, -2.05], 110, 0.24),
    piece('SM_Env_Fern_02', [-2.05, 0, 0.15], 40, 0.55),
    piece('SM_Env_Fern_03', [2.05, 0, -1.15], 200, 0.7),
    piece('SM_Env_Grass_Clump_01', [-1.95, 0, 1.75], 0, 0.7),
    piece('SM_Env_Grass_Clump_02', [2.1, 0, 0.75], 70, 0.6),
    piece('SM_Env_Grass_Clump_01', [1.85, 0, -2], 150, 0.8),
    piece('SM_Env_Grass_Clump_02', [-2.2, 0, -0.65], 300, 0.55),
    piece('SM_Prop_Rocks_01', [-2, 0, -0.2], 25, 0.7),
    piece('SM_Env_Rock_Small_10', [1.95, 0, 1.4], 80, 0.9),
    piece('SM_Env_Rock_Small_09', [1.7, 0, 1.75], 10),
    piece('SM_Prop_Bucket_02', [-0.1, 0, 0.7], 0, 0.8),
  ],
};

export const COMPARED: readonly [BuildingRecipe, BuildingRecipe] = [
  packWoodcutter,
  paintedWoodcutter,
];
