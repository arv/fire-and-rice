/**
 * The quarry. The tell is a rock face cut into square steps across the back.
 * A small thatched shelter for the mason stands at the front left. No cut
 * stone lies about: that shows only as the game's goods.
 */
import {block, piece, post} from '../../recipes/kit.ts';
import type {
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
  piece('SM_Prop_Bucket_01', [-1.08, 0, 1.45], 35, 0.75),
];

const quarry: BuildingRecipe = {
  key: 'quarry',
  name: 'Quarry',
  size: 1,
  tell: 'stepped rock face',
  parts: [...face, ...steps, ...shelter],
};

export default quarry;
