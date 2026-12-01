/**
 * The temple (tier II, M): a shingled hall with a veranda and paper doors
 * across the back, the pack's bell tower in the front east corner, an
 * incense urn on the path and a few graves to the west. The bell tower is the
 * tell. It is small and far enough south that the game camera sees the whole
 * hall past it, and its curved roof is shingled like the hall's.
 */
import {block, darkRoom, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Vec3} from '../../recipes/types.ts';

/** The deck the hall stands on, and the height of its walls. */
const DECK = 0.55;
const WALL_HIGH = 2.5;
/** The hall's walls: wall to wall, and the lines of its front and back. */
const WIDE = 5.6;
const FRONT = -1.35;
const BACK = -3.65;
const EAVE = DECK + WALL_HIGH - 0.2;

function hall(): Part[] {
  // house()'s roof is dropped (so its rise does not matter): ours is deeper,
  // to cover the veranda too.
  const walls = house({
    at: [0, DECK, (FRONT + BACK) / 2],
    size: [WIDE, FRONT - BACK],
    height: WALL_HIGH,
    // The front is paper doors, added below.
    front: [],
    back: ['plain', 'plain', 'plain'],
    left: ['plain', 'slats'],
    right: ['slats', 'plain'],
    rise: 1,
  }).filter(part => !('roof' in part));
  const frame: Vec3 = [-WIDE / 2, DECK, FRONT];
  const fit: Vec3 = [WIDE / 7.5, WALL_HIGH / 3, 1];
  return [
    block('box', 'stone', [0, 0, -2.15], [6.8, 0.25, 3.3]),
    block('box', 'wood', [0, 0.25, -2.15], [6.6, DECK - 0.25, 3.1]),
    ...walls,
    // A dark room behind the doors.
    darkRoom(
      [0, DECK, (FRONT + BACK) / 2 - 0.1],
      [WIDE - 0.4, WALL_HIGH - 0.3, FRONT - BACK - 0.5],
    ),
    piece('SM_Bld_Sliding_Door_02', frame, 0, fit),
    piece('SM_Bld_Sliding_Door_02_Glass', frame, 0, fit),
    // The two leaves, slid a little apart. The left one's pivot is at its
    // left edge and the right one's at its right.
    ...(
      [
        ['L', -1.65],
        ['R', 1.65],
      ] as const
    ).flatMap(([side, x]) => {
      const at: Vec3 = [x, DECK, FRONT - 0.08];
      const name = `SM_Bld_Sliding_Door_02_Door_${side}`;
      return [piece(name, at, 0, fit), piece(`${name}_Glass`, at, 0, fit)];
    }),
    // One deep roof over the hall and the veranda in front of it.
    {
      roof: 'shingle',
      at: [0, EAVE, -2.2],
      size: [WIDE + 0.8, 3.5, 1.9],
      gable: 'MI_Wall_Planks_01',
    },
    // The veranda: four posts, the beam they carry, a rail and steps.
    ...[-2.9, -1.1, 1.1, 2.9].map(x => post(x, -0.72, 2.4, DECK, 0.5)),
    block('box', 'wood', [0, DECK + 2.38, -0.72], [6.1, 0.2, 0.2]),
    piece('SM_Bld_Railing_03', [-2.9, DECK, -0.66], 0, [0.72, 0.8, 1]),
    piece('SM_Bld_Railing_03', [1.1, DECK, -0.66], 0, [0.72, 0.8, 1]),
    block('box', 'wood', [0, 0, -0.45], [1.9, 0.37, 0.3]),
    block('box', 'wood', [0, 0, -0.15], [1.9, 0.19, 0.3]),
  ];
}

/** Where the bell tower stands, and how much the pack's one is shrunk. */
const TOWER = {x: 2.4, z: 2.52, scale: 0.45};

/** A point given in the bell tower piece's own metres. */
function inTower(x: number, y: number, z: number): Vec3 {
  return [
    TOWER.x + x * TOWER.scale,
    y * TOWER.scale,
    TOWER.z + z * TOWER.scale,
  ];
}

function bellTower(): Part[] {
  return [
    {
      ...piece('SM_Bld_Shrine_02', inTower(0, 0, 0), 0, TOWER.scale),
      roofing: 'shingle',
    },
    // Both hang from under the roof; their pivots are where they hang from.
    piece('SM_Bld_Shrine_02_Bell_01', inTower(0, 4.45, -0.18), 0, TOWER.scale),
    piece(
      'SM_Bld_Shrine_02_Striker_01',
      inTower(-1.65, 4.6, -0.18),
      0,
      TOWER.scale,
    ),
  ];
}

const temple: BuildingRecipe = {
  key: 'temple',
  name: 'Temple',
  size: 2,
  tell: 'bell tower with a curved roof',
  post: {x: 0, z: 0.25, face: 180},
  parts: [
    ...hall(),
    ...bellTower(),
    // The path from the gate side to the steps, with an incense urn on it.
    block('box', 'stone', [0, 0, 1.95], [1, 0.05, 3.9]),
    block('box', 'stone', [0, 0, 1.2], [0.8, 0.3, 0.8]),
    piece('SM_Prop_Brazier_02', [0, 0.3, 1.2], 0, 1.3),
    piece('SM_Prop_Brazier_02_Insert_01', [0, 0.3, 1.2], 0, 1.3),
    piece('SM_Prop_Lantern_Stone_03', [-1.5, 0, 0]),
    piece('SM_Prop_Lantern_Stone_03', [1.3, 0, -0.05], 0, 0.9),
    // The graves.
    block('box', 'stone', [-2.5, 0, 2.3], [2.4, 0.06, 2.6]),
    piece('SM_Prop_Gravestone_05', [-3.25, 0.06, 1.35], 0, 0.9),
    piece('SM_Prop_Gravestone_03', [-2.35, 0.06, 1.45]),
    piece('SM_Prop_Gravestone_01', [-1.6, 0.06, 1.5], 8),
    piece('SM_Prop_Gravestone_02', [-3.2, 0.06, 2.8], -6),
    piece('SM_Prop_Gravestone_01', [-2.45, 0.06, 2.9]),
    piece('SM_Prop_Gravestone_04', [-1.65, 0.06, 2.8], 12),
  ],
};

export default temple;
