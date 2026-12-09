/**
 * Iron-sand pit, after the old way of getting it: cut into an earth bank and
 * wash the soil down a wooden sluice into a tank, where the heavy black sand
 * settles and the mud floats off. The dug sand stands in black heaps. A small
 * shed under the pack's brown tiles (tier II), open to the south, keeps the
 * sacks dry.
 *
 * The pack's own: the bank's rock, turf and gravel, the shed's walls and
 * tiles, the tub, sacks, baskets, bucket, rake and spade. Still ours: the
 * sluice (the pack has no trough) and the heaps of black sand.
 */
import {bare, block, house, piece, post} from '../../recipes/kit.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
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
    block('point', 'charred', [-0.05, 0, -0.5], [0.65, 0.28, 0.6]),
    {
      ...piece('SM_Env_Gravel_Pile_01', [-0.2, 0, -0.2], 30, 0.55),
      surface: 'mud',
    },
  ];
}

/** Where the sluice leaves the bank and where it ends over the tank. */
const HEAD = {z: -1.12, y: 1.22};
const FOOT = {z: 0.9, y: 0.42};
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

/**
 * The settling tank under the foot of the sluice: the pack's wooden tub
 * (pivot at a corner), with its water, and the sand that has settled
 * standing out of it.
 */
const TANK = {x: 0.4, z: 1.28, wide: 1.33, deep: 0.95, high: 0.4};
const tank: Part[] = [
  ...['SM_Prop_Bath_01', 'SM_Prop_Bath_01_Insert_01'].map(name =>
    piece(name, [TANK.x - TANK.wide / 2, 0, TANK.z - TANK.deep / 2], 0, [
      TANK.wide / 2.55,
      TANK.high,
      TANK.deep / 2.51,
    ]),
  ),
  block('point', 'charred', [0.58, 0.16, 1.24], [0.5, 0.24, 0.4]),
  block('point', 'charred', [0.24, 0.16, 1.36], [0.36, 0.16, 0.3]),
  grains(0.45, 0.24, 1.3, 0.35),
];

/** A scatter of loose black grit, `scale` times 1.2 m across. */
function grains(x: number, y: number, z: number, scale: number): Part {
  return {
    ...piece('SM_Env_Gravel_Pile_01', [x, y, z], (x + z) * 70, scale),
    surface: 'charred',
  };
}

function heap(x: number, z: number, wide: number, high: number): Part[] {
  return [
    block('point', 'charred', [x, 0, z], [wide, high, wide]),
    grains(x - 0.04, 0, z + 0.03, wide * 0.86),
  ];
}

/** The shed's middle, half its depth and its walls' height. */
const SHED_X = -1.11;
const SHED_Z = -0.95;
const SHED_HALF = 0.75;
const SHED_WALL = 1.6;
const RISE = 0.65;

const ironSandPit: BuildingRecipe = {
  key: 'ironSandPit',
  name: 'Iron-sand pit',
  size: 1,
  tell: 'wooden washing sluice from an earth bank, and heaps of black sand',
  parts: [
    ...bank(),
    ...bare([
      ...sluice(),
      ...tank,
      // The heaps of washed sand, each with loose grains spilt round its foot.
      ...heap(1.43, 0.22, 1.02, 0.78),
      ...heap(1.46, 1.34, 0.86, 0.54),
      // The digger's spade, blade down in the big heap.
      {
        piece: 'SM_Gen_Wep_Spade_01',
        at: [1.56, 0.52, 0.34],
        turn: 20,
        tilt: [-6, -16],
      },
    ]),
    // The shed, open to the south, under the pack's brown tiles (tier II).
    ...house({
      at: [SHED_X, 0, SHED_Z],
      size: [1.35, SHED_HALF * 2],
      height: SHED_WALL,
      front: [],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1,
    }).filter(part => !('roof' in part)),
    ...tileGable({
      at: [SHED_X, eaveY(SHED_WALL, 0.675, 1.05, RISE), SHED_Z],
      turn: 90,
      length: 2.0,
      run: 1.05,
      rise: RISE,
      overhang: 0.35,
      colour: 'red',
    }),
    ...bare([
      piece(
        'SM_Gen_Prop_Sack_Stack_02',
        [SHED_X - 0.1, 0, SHED_Z - 0.1],
        0,
        0.9,
      ),
      // Sorting in the yard: a tray of sand, a full sack and a bucket.
      piece('SM_Prop_Winnowing_Basket_01', [-1.2, 0, 0.8], 25, 1.15),
      block('point', 'charred', [-1.2, 0.04, 0.8], [0.5, 0.24, 0.46]),
      grains(-1.17, 0.07, 0.83, 0.38),
      piece('SM_Gen_Prop_Sack_01', [-1.7, 0, 0.1], -15),
      piece('SM_Prop_Bucket_01', [-0.6, 0, 1.6], 35, 0.8),
      // A back basket to carry the sand, and the rake for the sluice.
      piece('SM_Prop_Basket_04', [1.0, 0, 0.6], -20, 0.85),
      {
        piece: 'SM_Prop_Rake_01',
        at: [SLUICE_X - 0.45, 1.0, 0.1],
        turn: 90,
        tilt: [-12, 0],
      },
    ]),
  ],
};

export default ironSandPit;
