/**
 * Iron-sand pit, after the old way of getting it: cut into an earth bank and
 * wash the soil down a wooden sluice into a tank, where the heavy black sand
 * settles and the mud floats off. A small shingled shed stands open to the
 * south. No sand or sacks lie about: iron sand shows only as the game's
 * goods.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Vec3} from '../../recipes/types.ts';

/** The cut bank the pit is dug into, along the north edge. */
function bank(): Part[] {
  return [
    {
      ...piece('SM_Gen_Env_Rock_05', [0.77, 0, -1.37], 0, [0.57, 0.68, 0.55]),
      surface: 'earth',
    },
    {
      ...piece('SM_Gen_Env_Rock_06', [1.32, 0, -1.3], 15, [0.3, 0.42, 0.34]),
      surface: 'mud',
    },
    // Turf still on top of the bank, above the raw cut.
    piece('SM_Env_Grass_Clump_01', [1.05, 1.1, -1.5], 0, 0.6),
    piece('SM_Env_Grass_Clump_01', [1.55, 0.98, -1.4], 140, 0.5),
    piece('SM_Env_Grass_Clump_02', [0.15, 0.9, -1.55], 60, 0.45),
    piece('SM_Env_Fern_02', [0.05, 0, -1.55], 20, 0.4),
    // Fresh spoil at the foot of the cut.
    {
      ...piece('SM_Env_Gravel_Pile_01', [-0.2, 0, -0.2], 30, 0.55),
      surface: 'mud',
    },
  ];
}

/** Where the sluice leaves the bank and where it ends over the tank. */
const HEAD = {z: -1.12, y: 1.22};
const FOOT = {z: 0.78, y: 0.32};
const SLUICE_X = 0.45;

/** A sloping plank trough with water running down it, on two trestles. */
function sluice(): Part[] {
  const run = FOOT.z - HEAD.z;
  const drop = HEAD.y - FOOT.y;
  const angle = Math.atan2(drop, run);
  const length = Math.hypot(run, drop);
  const tilt = [(angle * 180) / Math.PI, 0] as const;
  const middle = {z: (HEAD.z + FOOT.z) / 2, y: (HEAD.y + FOOT.y) / 2};
  /** A board `up` metres off the trough's floor, measured across it. */
  const board = (
    surface: 'wood' | 'cutwood' | 'water',
    across: number,
    up: number,
    size: Vec3,
  ): Part => ({
    block: 'box',
    surface,
    at: [
      SLUICE_X + across,
      middle.y + up * Math.cos(angle),
      middle.z + up * Math.sin(angle),
    ],
    tilt,
    size,
  });
  const trestle = (z: number): Part[] => {
    const under = HEAD.y - ((z - HEAD.z) / run) * drop;
    return [
      post(SLUICE_X - 0.28, z, under, 0, 0.2),
      post(SLUICE_X + 0.28, z, under, 0, 0.2),
      block('box', 'wood', [SLUICE_X, under - 0.09, z], [0.66, 0.09, 0.1]),
    ];
  };
  return [
    board('cutwood', 0, 0, [0.5, 0.06, length]),
    board('cutwood', -0.27, 0, [0.07, 0.2, length]),
    board('cutwood', 0.27, 0, [0.07, 0.2, length]),
    board('water', 0, 0.06, [0.46, 0.03, length - 0.04]),
    // Riffles across the floor catch the heavy sand.
    ...[-0.5, -0.05, 0.4].map((t): Part => ({
      block: 'box',
      surface: 'wood',
      at: [
        SLUICE_X,
        middle.y - t * Math.sin(angle) + 0.09 * Math.cos(angle),
        middle.z + t * Math.cos(angle) + 0.09 * Math.sin(angle),
      ],
      tilt,
      size: [0.5, 0.05, 0.07],
    })),
    ...trestle(-0.55),
    ...trestle(0.15),
  ];
}

/** The settling tank under the foot of the sluice. */
const tank: Part[] = [
  block('box', 'water', [0.4, 0, 1.28], [1.2, 0.18, 0.9]),
  block('box', 'wood', [0.4, 0, 0.8], [1.36, 0.3, 0.09]),
  block('box', 'wood', [0.4, 0, 1.76], [1.36, 0.3, 0.09]),
  block('box', 'wood', [-0.24, 0, 1.28], [0.09, 0.3, 0.9]),
  block('box', 'wood', [1.04, 0, 1.28], [0.09, 0.3, 0.9]),
];

const ironSandPit: BuildingRecipe = {
  key: 'ironSandPit',
  name: 'Iron-sand pit',
  size: 1,
  tell: 'wooden washing sluice from an earth bank',
  parts: [
    ...bank(),
    ...sluice(),
    ...tank,
    // The shed.
    ...house({
      at: [-1.11, 0, -0.95],
      size: [1.35, 1.5],
      height: 1.75,
      front: [],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      roof: 'shingle',
      rise: 0.95,
      eaves: [0.25, 0.2],
      ridge: 'z',
    }),
    piece('SM_Prop_Bucket_01', [-0.6, 0, 1.45], 35, 0.9),
  ],
};

export default ironSandPit;
