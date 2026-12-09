/**
 * The quarry. The tell is the cut face: three square steps cut down from the
 * rock across the back, a block half cut on the lowest with iron wedges
 * driven along its split, and the next block marked out with wedges on the
 * step above. In front a tripod hoist of timbers lowers a dressed block in rope
 * slings onto a sledge over log rollers, finished stone waits in a stack on
 * wooden spacers, a ladder leans on the face, and the mason's low open shed
 * at the front left holds his bench and tools. Nothing stands higher than
 * the rock, and the rock meets the hill as before.
 *
 * The pack's own: the rock, gravel, tools, bench, timbers, rope, bucket,
 * baskets, ladder and posts. Still ours: the cut steps and dressed blocks,
 * the sledge and its rollers (the pack has no squared stone or rollers), and
 * the thatch.
 */
import {bare, block, flag, piece, post} from '../../recipes/kit.ts';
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

/**
 * Where stone has come away: three square steps cut down from the face,
 * each lower one further out. On the lowest a block is half cut, standing
 * proud with a dark split behind it and iron wedges driven along the split;
 * on the middle step the next block is marked out with a row of wedges.
 */
const STEP = [
  {x: -0.15, z: -0.85, wide: 1.6, high: 1.3, deep: 0.42},
  {x: -0.2, z: -0.45, wide: 2.1, high: 0.85, deep: 0.42},
  {x: -0.25, z: -0.03, wide: 2.0, high: 0.42, deep: 0.44},
] as const;

/** A row of iron wedges driven into the stone along x, at height `y`. */
function wedges(from: number, to: number, y: number, z: number): Part[] {
  const count = Math.round((to - from) / 0.14) + 1;
  return Array.from({length: count}, (_, i) =>
    block(
      'point',
      'charred',
      [from + ((to - from) * i) / (count - 1), y - 0.04, z],
      [0.08, 0.14, 0.06],
    ),
  );
}

const HALF_CUT = {x: 0.42, wide: 0.66, high: 0.4};

const steps: Part[] = [
  ...STEP.map(step =>
    block(
      'box',
      'stone',
      [step.x, 0, step.z],
      [step.wide, step.high, step.deep],
    ),
  ),
  // The half-cut block on the lowest step, and its split.
  block(
    'box',
    'stone',
    [HALF_CUT.x, STEP[2].high, STEP[2].z + 0.03],
    [HALF_CUT.wide, HALF_CUT.high, 0.36],
  ),
  block(
    'box',
    'charred',
    [HALF_CUT.x, STEP[2].high, STEP[2].z - 0.17],
    [HALF_CUT.wide + 0.02, HALF_CUT.high - 0.02, 0.035],
  ),
  ...wedges(
    HALF_CUT.x - 0.26,
    HALF_CUT.x + 0.26,
    STEP[2].high + HALF_CUT.high + 0.08,
    STEP[2].z - 0.17,
  ),
  // The next block marked out on the middle step.
  block(
    'box',
    'charred',
    [-0.62, STEP[1].high, STEP[1].z],
    [0.62, 0.012, 0.035],
  ),
  ...wedges(-0.88, -0.36, STEP[1].high + 0.08, STEP[1].z),
];

/** The mason's tools, put down where he was working. */
const tools: Part[] = [
  // Head on the ground, haft leaning back on the lowest step.
  {
    piece: 'SM_Gen_Wep_Pickaxe_01',
    at: [-0.5, 0.63, 0.32],
    tilt: [-20, 180],
    scale: 1.2,
  },
  piece('SM_Prop_Mallet_01', [-1.0, STEP[2].high + 0.035, -0.05], 65, 0.5),
  piece('SM_Prop_Tool_Chisel_01', [0.0, STEP[1].high, -0.4], 70),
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

/** The sledge on its rollers, waiting under the hoist for its block. */
const sledge: Part[] = [
  roller(0.82, 0.98, 0.98),
  roller(0.82, 1.38, 0.98),
  roller(0.82, 1.76, 0.98),
  block('box', 'wood', [0.54, 0.18, 1.34], [0.13, 0.12, 1.14]),
  block('box', 'wood', [1.1, 0.18, 1.34], [0.13, 0.12, 1.14]),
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
 * The hoist: a tripod of the pack's timbers standing over the sledge, no
 * higher than the rock face behind it, with a dressed block hanging from it
 * in rope slings on its way down onto the sledge.
 */
const HOIST = {x: 0.82, z: 1.2, apex: 2.0};

/** A pack timber from a foot on the ground to the top of the tripod. */
function leg(x: number, z: number): Part {
  const dx = HOIST.x - x;
  const dz = HOIST.z - z;
  const across = Math.hypot(dx, dz);
  return {
    piece: 'SM_Bld_Wall_Block_Pillar_01',
    at: [x, 0, z],
    turn: (Math.atan2(dx, dz) * 180) / Math.PI,
    tilt: [(Math.atan2(across, HOIST.apex) * 180) / Math.PI, 0],
    scale: [0.42, Math.hypot(across, HOIST.apex) / 1.52, 0.42],
  };
}

const BLOCK_Y = 0.78;

const hoist: Part[] = [
  leg(HOIST.x - 0.95, HOIST.z + 0.55),
  leg(HOIST.x + 0.95, HOIST.z + 0.55),
  leg(HOIST.x, HOIST.z - 0.95),
  // The pulley block lashed at the top, and the rope down from it.
  block(
    'drum',
    'wood',
    [HOIST.x, HOIST.apex - 0.3, HOIST.z],
    [0.16, 0.22, 0.16],
  ),
  piece('SM_Gen_Prop_Rope_01', [HOIST.x, BLOCK_Y + 0.42, HOIST.z], 0, [
    1.5,
    (HOIST.apex - 0.3 - BLOCK_Y - 0.42) / 3,
    1.5,
  ]),
  // Slings under the block, up to the hook.
  ...[-0.2, 0.2].map((side): Part => ({
    piece: 'SM_Gen_Prop_Rope_01',
    at: [HOIST.x + side, BLOCK_Y, HOIST.z],
    tilt: [0, side * 80],
    scale: [1.5, 0.15, 1.5],
  })),
  block('box', 'stone', [HOIST.x, BLOCK_Y, HOIST.z], [0.66, 0.4, 0.56]),
];

/** The owner's banner, at the front right, clear of the shed. */
const banner = flag(1.72, 1.75, 2.6);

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
  tell: 'stepped rock face with a half-cut block, and a tripod hoist',
  parts: [
    ...face,
    ...steps,
    ...rubble,
    ...bare([...tools, ...stack, ...sledge, ...shed, ...hoist]),
    ladder,
    banner,
  ],
};

export default quarry;
