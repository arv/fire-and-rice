/**
 * Swordsmith, tier III. A smith's forge is closed, dark and kept pure like a
 * shrine, so this is not an open yard like the smithy's or the tatara's: a
 * tall, narrow tiled house with its gable to the front, a sacred straw rope
 * with white paper streamers over the door, and the new blades on white cloth.
 */
import {block, house, piece} from '../../recipes/kit.ts';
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

/** How far the sword bench leans towards the camera, in degrees. */
const LEAN = 30;

/**
 * New blades laid out on white cloth, on a bench that leans to the south so
 * they show from the game camera. Each lies with its edge to the low side.
 */
function bladeBench(x: number, z: number): Part[] {
  const sin = Math.sin((LEAN * Math.PI) / 180);
  const cos = Math.cos((LEAN * Math.PI) / 180);
  const middle = 0.64;
  const board = (
    surface: 'wood' | 'cloth',
    lift: number,
    size: readonly [number, number, number],
  ): Part => ({
    block: 'box',
    surface,
    at: [x, middle + lift * cos, z + lift * sin],
    tilt: [LEAN, 0],
    size,
  });
  return [
    board('wood', 0, [1.45, 0.07, 0.98]),
    board('cloth', 0.07, [1.35, 0.02, 0.86]),
    // Legs: short at the front, tall at the back.
    ...[-0.6, 0.6].flatMap(dx => [
      block('box', 'wood', [x + dx, 0, z + 0.32], [0.1, 0.46, 0.1]),
      block('box', 'wood', [x + dx, 0, z - 0.32], [0.1, 0.84, 0.1]),
    ]),
    // `down` is metres down the slope from the middle of the board.
    ...[-0.27, 0, 0.27].map((down): Part => {
      const lift = 0.13;
      return {
        piece: 'SM_Wep_Sword_01',
        at: [
          x - 0.38,
          middle + lift * cos - down * sin,
          z + lift * sin + down * cos,
        ],
        tilt: [LEAN, -90],
        scale: [1, 0.86, 1],
      };
    }),
  ];
}

const swordsmith: BuildingRecipe = {
  key: 'swordsmith',
  name: 'Swordsmith',
  size: 1,
  tell: 'sacred rope and white streamers over the door, new blades on white cloth',
  post: {x: 1.17, z: 1.85, face: 180},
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
    ...bladeBench(1.17, 1.38),
    // Bales of charcoal under the east eaves.
    piece('SM_Prop_StrawBag_01', [1.55, 0, -0.55], 0, 0.55),
    piece('SM_Prop_StrawBag_01', [1.55, 0, -1.45], 0, 0.55),
  ],
};

export default swordsmith;
