/**
 * Swordsmith, tier III. A smith's forge is closed, dark and kept pure like a
 * shrine, so this is not an open yard like the smithy's or the tatara's: a
 * tall, narrow tiled house with its gable to the front and a sacred straw
 * rope with white paper streamers over the door. No blades or charcoal lie
 * about: those show only as the game's goods.
 */
import {block, house} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The middle of the house, east to west and north to south. */
const MID = -0.3;
const MID_Z = -0.55;

/** In front of the door posts, where the rope hangs. */
const ROPE_Z = 0.72;

/** Where the rope is tied and how thick it is there: [x, y, thickness]. */
const ROPE: readonly (readonly [number, number, number])[] = [
  [MID - 1.3, 2.3, 0.11],
  [MID - 0.68, 2.14, 0.17],
  [MID, 2.08, 0.22],
  [MID + 0.68, 2.14, 0.17],
  [MID + 1.3, 2.3, 0.11],
];

/** The shimenawa: a straw rope, thick in the middle, sagging between posts. */
function sacredRope(): Part[] {
  return ROPE.slice(1).map((to, i): Part => {
    const from = ROPE[i]!;
    const dx = to[0] - from[0];
    const dy = from[1] - to[1];
    return {
      block: 'drum',
      surface: 'straw',
      // A drum stands on its base, so tip it over from the right-hand end.
      at: [to[0], to[1], ROPE_Z],
      tilt: [0, (Math.atan2(dx, dy) * 180) / Math.PI],
      size: [
        Math.max(from[2], to[2]),
        Math.hypot(dx, dy) + 0.03,
        Math.max(from[2], to[2]),
      ],
    };
  });
}

/** A zigzag paper streamer. `top` is inside the rope it hangs from. */
function streamer(x: number, top: number): Part[] {
  return [0, 1, 2].map(step =>
    block(
      'box',
      'cloth',
      [x + (step % 2) * 0.1, top - 0.18 * (step + 1), ROPE_Z + 0.05],
      [0.19, 0.19, 0.03],
    ),
  );
}

/** The quenching trough: a long wooden box of water. */
function trough(x: number, z: number): Part[] {
  return [
    block('box', 'wood', [x - 0.2, 0, z], [0.08, 0.42, 1.2]),
    block('box', 'wood', [x + 0.2, 0, z], [0.08, 0.42, 1.2]),
    block('box', 'wood', [x, 0, z - 0.56], [0.34, 0.42, 0.08]),
    block('box', 'wood', [x, 0, z + 0.56], [0.34, 0.42, 0.08]),
    block('box', 'water', [x, 0.02, z], [0.33, 0.33, 1.05]),
  ];
}

const swordsmith: BuildingRecipe = {
  key: 'swordsmith',
  name: 'Swordsmith',
  size: 1,
  tell: 'sacred rope and white streamers over the door',
  smoke: [MID, 4.2, MID_Z - 0.5],
  parts: [
    // A stone plinth and a step up to the door.
    block('box', 'stone', [MID, 0, MID_Z], [2.8, 0.25, 2.45]),
    block('box', 'stone', [MID, 0, 0.82], [1.3, 0.13, 0.36]),
    ...house({
      at: [MID, 0.25, MID_Z],
      size: [2.5, 2.2],
      height: 2.35,
      front: ['door'],
      back: ['plain'],
      left: ['slats'],
      right: ['window'],
      roof: 'tile',
      rise: 1.6,
      eaves: [0.3, 0.4],
      ridge: 'z',
      gable: 'MI_Wall_01',
    }),
    ...sacredRope(),
    ...streamer(MID - 0.93, 2.19),
    ...streamer(MID - 0.37, 2.1),
    ...streamer(MID + 0.28, 2.09),
    ...streamer(MID + 0.84, 2.17),
    ...trough(-1.55, 1.3),
  ],
};

export default swordsmith;
