/**
 * The scribe house: a raised study under the pack's terracotta tiles, its
 * paper doors slid wide open so the writing desk shows from the street: ink
 * stone, brushes and a scroll on the desk, shelves of scrolls and boxes of
 * paper behind. In the yard is the work that sets it apart, a land survey:
 * the map of the paddies spread on a low table, the banded measuring rods in
 * their rack, the measuring rope and the boundary stakes.
 *
 * The scribe works in the yard, facing the street: kneeling on a cushion at
 * the map with brush and ink, and standing over the stakes to count them
 * into the record (`post`, and src/render/art/workClipsQuiet.ts).
 *
 * Still made by our code: the dark of the room and under its floor, the map
 * drawn on the table, the banded rods and their rack, and the red-topped
 * stakes (the pack has no surveyor's things).
 */
import {bare, block, darkRoom, piece, post} from '../../recipes/kit.ts';
import {shoji, walls} from '../../recipes/kitCulture.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part, Surface} from '../../recipes/types.ts';

/** The study's middle, its size, and the top of its raised floor. */
const ROOM_X = -0.5;
const ROOM_Z = -1;
const HALF_W = 1.25;
const HALF_D = 0.7;
const FLOOR = 0.3;
const WALL_HIGH = 2;
const FRONT = ROOM_Z + HALF_D;

/** The map table's middle, and the height of its top. */
const MAP = [-0.65, 1.4] as const;
const TOP = 0.39;

/** Where the scribe kneels at the map, facing south over its near edge; the
 * ink stone by the right hand; and where the stakes are counted. */
const DESK = {x: MAP[0] + 0.1, z: MAP[1] - 0.55 - 0.32};
const INK = [DESK.x - 0.34, DESK.z + 0.52] as const;
const STAKES = {x: 1.58, z: 0.62};

function study(): Part[] {
  const run = HALF_D + 0.35;
  const rise = 0.95;
  return [
    block(
      'box',
      'charred',
      [ROOM_X, 0, ROOM_Z + 0.15],
      [HALF_W * 2 - 0.1, FLOOR - 0.08, HALF_D * 2 + 0.25],
    ),
    piece(
      'SM_Bld_Floor_02',
      [ROOM_X - HALF_W, FLOOR - 0.1, ROOM_Z - HALF_D],
      0,
      [(HALF_W * 2) / 2.5, 1, (HALF_D * 2 + 0.35) / 2.5],
    ),
    ...walls({
      at: [ROOM_X, FLOOR, ROOM_Z],
      size: [HALF_W * 2, HALF_D * 2],
      height: WALL_HIGH,
      front: [],
      back: ['plain', 'plain'],
      left: ['slats'],
      right: ['lattice'],
    }),
    darkRoom(
      [ROOM_X, FLOOR + 0.02, ROOM_Z - 0.2],
      [HALF_W * 2 - 0.4, WALL_HIGH - 0.3, HALF_D * 2 - 0.7],
    ),
    // The paper doors, slid wide to the east.
    ...shoji(
      'SM_Bld_Sliding_Door_01',
      [ROOM_X - HALF_W, FLOOR, FRONT],
      HALF_W * 2,
      WALL_HIGH,
      0,
      1.05,
    ),
    ...tileGable({
      at: [ROOM_X, eaveY(FLOOR + WALL_HIGH, HALF_D, run, rise), ROOM_Z],
      length: HALF_W * 2 + 0.5,
      run,
      rise,
      overhang: 0.4,
      colour: 'red',
    }),
    ...bare([
      // Inside: shelves of scrolls against the back wall, the desk in front.
      piece('SM_Prop_Shelf_02', [ROOM_X - 0.35, FLOOR, ROOM_Z - 0.4], 0, 0.75),
      piece('SM_Prop_Desk_01', [ROOM_X - 0.3, FLOOR, ROOM_Z + 0.25], 0, 1.4),
      piece('SM_Prop_Inkstone_01', [
        ROOM_X - 0.55,
        FLOOR + 0.25,
        ROOM_Z + 0.25,
      ]),
      piece('SM_Prop_Inkstone_01_Ink_01', [
        ROOM_X - 0.55,
        FLOOR + 0.25,
        ROOM_Z + 0.25,
      ]),
      piece('SM_Prop_Brush_Holder_01', [
        ROOM_X - 0.85,
        FLOOR + 0.25,
        ROOM_Z + 0.2,
      ]),
      piece(
        'SM_Prop_Scroll_02',
        [ROOM_X - 0.15, FLOOR + 0.25, ROOM_Z + 0.25],
        90,
        0.6,
      ),
      piece('SM_Prop_Pillow_02', [ROOM_X - 0.3, FLOOR, ROOM_Z + 0.75], 0, 0.75),
      // Paper in a box and rolled scrolls by the door.
      piece('SM_Prop_Box_01', [ROOM_X + 0.75, FLOOR, ROOM_Z + 0.35], -10),
      piece(
        'SM_Prop_Scroll_01',
        [ROOM_X + 0.75, FLOOR + 0.21, ROOM_Z + 0.35],
        80,
      ),
    ]),
  ];
}

/** A flat patch or ink stroke on the map, measured from the map's middle. */
function ink(
  surface: Surface,
  x: number,
  z: number,
  width: number,
  depth: number,
  turn = 0,
  layer = 0,
): Part {
  return block(
    'box',
    surface,
    [MAP[0] + x, TOP + 0.012 + layer * 0.004, MAP[1] + z],
    [width, 0.008, depth],
    turn,
  );
}

/** A measuring rod, banded red and white so each length can be counted. */
function rod(x: number, z: number, bands: number): Part[] {
  const band = 0.3;
  return Array.from({length: bands}, (_, i) =>
    block(
      'drum',
      i % 2 ? 'vermilion' : 'cloth',
      [x, i * band, z],
      [0.08, band, 0.08],
    ),
  );
}

/** A boundary stake with its top painted red. */
function stake(x: number, z: number, height: number): Part[] {
  return [
    block('box', 'cutwood', [x, 0, z], [0.07, height, 0.07], 20),
    block('box', 'vermilion', [x, height, z], [0.09, 0.12, 0.09], 20),
  ];
}

function survey(): Part[] {
  return [
    // The map of the paddies, on a low table.
    piece('SM_Prop_Table_01', [MAP[0], 0, MAP[1]], 90, [1.15, 1.25, 1.35]),
    block('box', 'cloth', [MAP[0], TOP, MAP[1]], [1.74, 0.012, 0.94]),
    // The plots already surveyed, the stream, and the paths between.
    ink('straw', -0.56, -0.22, 0.44, 0.32),
    ink('straw', -0.04, -0.24, 0.48, 0.28),
    ink('straw', -0.5, 0.18, 0.52, 0.34),
    ink('water', 0.42, -0.14, 0.1, 0.52, 24, 1),
    ink('water', 0.47, 0.26, 0.1, 0.4, -18, 1),
    ink('charred', -0.15, -0.02, 1.3, 0.025, 3, 2),
    ink('charred', -0.3, -0.22, 0.025, 0.38, 6, 2),
    ink('charred', 0.12, 0.28, 0.46, 0.025, -6, 2),
    // The surveyor's seal.
    ink('vermilion', 0.7, -0.34, 0.1, 0.1, 0, 2),
    // A roll of paper holds one end flat.
    piece('SM_Prop_Scroll_01', [MAP[0] - 0.83, TOP, MAP[1]], 0, 1.25),
    // The cushion the scribe kneels on, and the ink ground ready on the map.
    piece('SM_Prop_Pillow_02', [DESK.x, 0, DESK.z - 0.08], 0, 0.9),
    piece('SM_Prop_Inkstone_01', [INK[0], TOP + 0.012, INK[1]], 180),
    piece('SM_Prop_Inkstone_01_Ink_01', [INK[0], TOP + 0.012, INK[1]], 180),
    // The writing things, on a stand by the table.
    piece('SM_Prop_Stand_01', [0.72, 0, 1.45], -15, [1.3, 1.5, 1.3]),
    piece('SM_Prop_Inkstone_01', [0.62, 0.23, 1.47], -15, 1.4),
    piece('SM_Prop_Brush_Holder_01', [0.92, 0.23, 1.41]),
    // The measuring rods, stood upright in their rack.
    post(1.15, -0.62, 1.25, 0, 0.22),
    post(1.9, -0.62, 1.25, 0, 0.22),
    block('box', 'wood', [1.525, 1.12, -0.62], [0.9, 0.09, 0.09]),
    ...rod(1.32, -0.53, 8),
    ...rod(1.53, -0.53, 9),
    ...rod(1.74, -0.53, 7),
    // The measuring rope, coiled, and stakes waiting to be driven.
    piece('SM_Gen_Prop_Rope_03', [1.5, 0, 0.12], 0, [0.55, 1.6, 0.55]),
    piece('SM_Prop_Bucket_01', [1.62, 0, 1.12], 0, 0.9),
    ...stake(1.54, 1.08, 0.66),
    ...stake(1.7, 1.1, 0.74),
    ...stake(1.63, 1.19, 0.58),
  ];
}

const scribeHouse: BuildingRecipe = {
  key: 'scribeHouse',
  name: 'Scribe house',
  size: 1,
  tell: 'a study open on its writing desk, and a survey map beside banded rods',
  post: [
    {...STAKES, face: 0, work: 0, seconds: 9},
    {...DESK, face: 0, work: 1, seconds: 16},
    {...DESK, face: 0, work: 2, seconds: 8},
  ],
  parts: [...study(), ...bare(survey())],
};

export default scribeHouse;
