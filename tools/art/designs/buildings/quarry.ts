/**
 * The quarry. The tell is a rock face cut into square steps across the back,
 * with grey dressed stone in front: a stack on wooden spacers, and one block
 * on a sledge over log rollers, on its way out to the south. Shear legs
 * stand over the stack to lift it, a ladder leans on the face, and the
 * mason's low open shed at the front left holds his bench and tools.
 *
 * The pack's own: the rock, gravel, tools, bench, poles, rope, bucket,
 * baskets, ladder and posts. Still ours: the cut steps and dressed blocks,
 * the sledge and its rollers (the pack has no squared stone or rollers), and
 * the thatch.
 */
import {block, piece, post} from '../../recipes/kit.ts';
import type {
  BlockPart,
  BuildingRecipe,
  Part,
  PiecePart,
  Vec3,
} from '../../recipes/types.ts';

/** The pack's rocks load nearly black, so they take the plain stone. */
function rock(
  name: string,
  at: Vec3,
  turn: number,
  scale: number | Vec3,
): PiecePart {
  return {...piece(name, at, turn, scale), surface: 'stone'};
}

/**
 * The untouched hill behind the cutting. The pack's cliffs are some 14 m
 * wide, and reach below their pivot, so they sit in the ground.
 */
const face: Part[] = [
  rock('SM_Env_Rock_Cliff_05', [-0.78, 0, -1.28], 0, [0.165, 0.235, 0.15]),
  rock('SM_Env_Rock_Cliff_06', [0.9, 0, -1.34], 0, [0.138, 0.165, 0.125]),
  rock('SM_Env_Rock_07', [1.62, 0, -0.62], 40, [0.11, 0.1, 0.11]),
];

/** Where stone has come away: two square steps cut into the foot of it. */
const steps: Part[] = [
  block('box', 'stone', [-0.08, 0, -0.72], [0.96, 0.92, 0.46]),
  block('box', 'stone', [-0.46, 0, -0.34], [2, 0.44, 0.66]),
  // The next stone to split off: a row of iron wedges along the line.
  ...[0.06, 0.2, 0.34, 0.48].map(x =>
    block('box', 'charred', [x, 0.44, -0.3], [0.07, 0.09, 0.13]),
  ),
];

/** The mason's tools, put down where he was working. */
const tools: Part[] = [
  // Head on the ground, haft leaning back on the lower step.
  {
    piece: 'SM_Gen_Wep_Pickaxe_01',
    at: [-0.24, 0.63, -0.03],
    tilt: [-20, 180],
    scale: 1.2,
  },
  piece('SM_Prop_Mallet_01', [-0.82, 0.475, -0.26], 65, 0.5),
  piece('SM_Prop_Tool_Chisel_01', [-1.13, 0.44, -0.18], 70),
];

/** A log lying east to west, resting on the ground. */
function roller(x: number, z: number, length: number): BlockPart {
  return {
    block: 'drum',
    surface: 'cutwood',
    at: [x + length / 2, 0.09, z],
    tilt: [0, 90],
    size: [0.18, length, 0.18],
  };
}

/** One dressed block on a sledge, on rollers, heading out of the quarry. */
const sledge: Part[] = [
  roller(0.82, 0.98, 0.98),
  roller(0.82, 1.38, 0.98),
  roller(0.82, 1.76, 0.98),
  block('box', 'wood', [0.54, 0.18, 1.34], [0.13, 0.12, 1.14]),
  block('box', 'wood', [1.1, 0.18, 1.34], [0.13, 0.12, 1.14]),
  block('box', 'stone', [0.82, 0.3, 1.3], [0.76, 0.46, 0.68]),
];

/**
 * Finished stone, two blocks under one. The wooden spacers and the gap keep
 * the three blocks apart to the eye.
 */
const stack: Part[] = [
  block('box', 'stone', [0.72, 0, 0.3], [0.58, 0.42, 0.56], 2),
  block('box', 'stone', [1.52, 0, 0.3], [0.7, 0.42, 0.56], -3),
  block('box', 'cutwood', [0.82, 0.42, 0.3], [0.09, 0.08, 0.72]),
  block('box', 'cutwood', [1.4, 0.42, 0.3], [0.09, 0.08, 0.72]),
  block('box', 'stone', [1.11, 0.5, 0.3], [0.76, 0.4, 0.5], 5),
];

/** Chips and offcuts from the dressing. */
const rubble: Part[] = [
  rock('SM_Env_Gravel_Pile_01', [-0.2, 0, 0.62], 20, 0.72),
  rock('SM_Env_Gravel_Pile_01', [-1.38, 0, -0.02], 110, 0.55),
  rock('SM_Env_Rock_Small_10', [-0.3, 0.02, 1.56], 15, 0.75),
  rock('SM_Env_Rock_Small_10', [1.66, 0.02, -0.2], 130, 0.75),
  rock('SM_Env_Rock_Small_09', [0.08, 0.02, 1.18], 60, 1),
  rock('SM_Env_Rock_Small_09', [0.34, 0.02, 0.76], 200, 0.85),
];

/**
 * The mason's shed, low and open to the south under a thatch: his bench
 * inside with the mallet and chisels on it, a back basket for the chips at
 * its side, and a bucket to wet the stone.
 */
const SHED_X = -1.3;
const SHED_Z = 1.2;

const shed: Part[] = [
  ...[SHED_Z - 0.55, SHED_Z + 0.55].flatMap(z => [
    post(SHED_X - 0.55, z, 1.4, 0, 0.3),
    post(SHED_X + 0.55, z, 1.4, 0, 0.3),
  ]),
  {
    roof: 'thatch',
    at: [SHED_X, 1.28, SHED_Z],
    turn: 90,
    size: [1.7, 1.45, 0.6],
  },
  piece(
    'SM_Prop_Workbench_01',
    [SHED_X, 0, SHED_Z - 0.3],
    0,
    [0.52, 0.85, 0.55],
  ),
  piece('SM_Prop_Mallet_01', [SHED_X - 0.15, 0.73, SHED_Z - 0.3], 80, 0.45),
  piece('SM_Prop_Tool_Chisel_01', [SHED_X + 0.2, 0.71, SHED_Z - 0.35], 60),
  piece('SM_Prop_Tool_Chisel_02', [SHED_X + 0.3, 0.71, SHED_Z - 0.25], 75),
  piece('SM_Prop_Basket_04', [SHED_X + 0.7, 0, SHED_Z + 0.45], -30, 0.85),
  piece('SM_Prop_Bucket_01', [SHED_X - 0.45, 0, SHED_Z + 0.55], 35, 0.7),
];

/**
 * The hoist: shear legs of two pack poles over the finished stone, lower
 * than the rock face behind them, with the rope and the bucket.
 */
const HOIST_X = 1.12;
const HOIST_Z = 0.3;
const APEX = 2.05;

const hoist: Part[] = [
  ...[-1, 1].map((side): Part => ({
    piece: 'SM_Prop_Pole_01',
    at: [HOIST_X + side * 0.75, 0, HOIST_Z],
    tilt: [0, side * 20],
    scale: [1.6, APEX / 5.15 / Math.cos((20 * Math.PI) / 180), 1.6],
  })),
  piece('SM_Gen_Prop_Rope_01', [HOIST_X, 1.22, HOIST_Z], 0, [1, 0.28, 1]),
  piece('SM_Prop_Well_Roof_01_Bucket_01', [HOIST_X, 1.24, HOIST_Z], 20, 0.8),
];

/** A ladder up the face to the next ledge. */
const ladder: Part = {
  piece: 'SM_Prop_Ladder_01',
  at: [-1.5, 0, -0.55],
  tilt: [-16, 0],
  scale: [0.9, 0.62, 1],
};

const quarry: BuildingRecipe = {
  key: 'quarry',
  name: 'Quarry',
  size: 1,
  tell: 'stepped rock face and cut stone',
  parts: [
    ...face,
    ...steps,
    ...tools,
    ...stack,
    ...sledge,
    ...rubble,
    ...shed,
    ...hoist,
    ladder,
  ],
};

export default quarry;
