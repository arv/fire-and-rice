/**
 * The quarry. The tell is a rock face cut into square steps across the back,
 * with grey dressed stone in front: a stack on wooden spacers, and one block
 * on a sledge over log rollers, on its way out to the south. A small thatched
 * shelter for the mason stands at the front left.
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
 * The shelter, thatch sloping to the south. The posts stand in from the
 * eaves, where the underside of the roof is higher, and a beam along each
 * pair carries it.
 */
const shelter: Part[] = [
  ...[0.73, 1.63].flatMap(z => [
    post(-1.7, z, 1.64, 0, 0.36),
    post(-0.86, z, 1.64, 0, 0.36),
    block('box', 'wood', [-1.28, 1.6, z], [1.12, 0.13, 0.14]),
  ]),
  {roof: 'thatch', at: [-1.28, 1.48, 1.18], size: [1.3, 1.3, 0.55]},
  piece('SM_Prop_Basket_01', [-1.45, 0, 1.0], 0, 0.85),
  piece('SM_Prop_Bucket_01', [-1.08, 0, 1.45], 35, 0.75),
];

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
    ...shelter,
  ],
};

export default quarry;
