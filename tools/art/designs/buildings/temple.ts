/**
 * The temple (M): the grandest of the quiet buildings. One great hall stands
 * at the back on posts, under a steep roof of the pack's terracotta tiles with
 * deep eaves, and a gabled porch juts from it over red steps. Paper doors
 * slide open across the front behind a red railing. The bell hangs in its
 * own small tower in the front east corner, under the same terracotta tiles, and
 * stone lanterns, a bronze incense burner and the graves of the parish
 * fill the yard. Wide and low, where the castle is tall on stone.
 *
 * The monk works in the yard, in view from the south: sweeping the flagstone
 * path and the ground before the hall, and kneeling to pray at the graves
 * with the broom laid down behind him (`post`, and src/render/art/
 * workClipsQuiet.ts).
 *
 * Still made by our code: the dark under the floor and the room behind the
 * doors, the bell tower's tie beams, and the flagstones of the path (the
 * pack has no flat paving).
 */
import {block, darkRoom, piece, post} from '../../recipes/kit.ts';
import {shoji, walls} from '../../recipes/kitCulture.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The hall's floor, on posts. */
const FLOOR = 0.6;
const WALL_HIGH = 2.6;
/** Half the hall's width, and the lines of its front and back walls. */
const HALF_X = 3;
const FRONT = -1.2;
const BACK = -3.4;
const MIDDLE = (FRONT + BACK) / 2;
/** The veranda's front edge, where the steps go down. */
const EDGE = -0.55;

/** The great roof: eave to ridge across, and up. */
const RUN = (FRONT - BACK) / 2 + 0.5;
const RISE = 2.1;
const EAVE = eaveY(FLOOR + WALL_HIGH, (FRONT - BACK) / 2, RUN, RISE);

function hall(): Part[] {
  return [
    // The dark under the floor, behind its posts.
    block(
      'box',
      'charred',
      [0, 0, (BACK + EDGE) / 2],
      [HALF_X * 2 - 0.3, FLOOR, BACK - EDGE - 0.3],
    ),
    ...[-HALF_X, -1.5, 1.5, HALF_X].map(x =>
      post(x, EDGE - 0.1, FLOOR, 0, 0.3),
    ),
    ...walls({
      at: [0, FLOOR, MIDDLE],
      size: [HALF_X * 2, FRONT - BACK],
      height: WALL_HIGH,
      // The front is paper doors, below.
      front: [],
      back: ['plain', 'window', 'plain'],
      left: ['plain', 'slats'],
      right: ['slats', 'plain'],
    }),
    darkRoom(
      [0, FLOOR, MIDDLE - 0.05],
      [HALF_X * 2 - 0.4, WALL_HIGH - 0.3, FRONT - BACK - 0.4],
    ),
    ...shoji(
      'SM_Bld_Sliding_Door_02',
      [-HALF_X, FLOOR, FRONT],
      HALF_X * 2,
      WALL_HIGH,
      0,
      0.5,
    ),
    // The great roof.
    ...tileGable({
      at: [0, EAVE, MIDDLE],
      length: HALF_X * 2 + 1.4,
      run: RUN,
      rise: RISE,
      overhang: 0.75,
      colour: 'red',
    }),
    // The veranda: a deck along the front, the red railing either side of
    // the steps.
    ...[-3.75, -1.25, 1.25].map(x =>
      piece('SM_Bld_Floor_02', [x, FLOOR - 0.1, FRONT], 0, [1, 1, 0.27]),
    ),
    piece('SM_Bld_Railing_03', [-HALF_X, FLOOR, EDGE - 0.05], 0, [0.82, 1, 1]),
    piece('SM_Bld_Railing_03', [0.95, FLOOR, EDGE - 0.05], 0, [0.82, 1, 1]),
  ];
}

/** The gabled porch over the steps, its far end running into the roof. */
function porch(): Part[] {
  const eave = 2.95;
  return [
    // Steps from the yard up to the veranda: foot to the south.
    piece('SM_Bld_Steps_02', [0, 0, EDGE + 0.62], 0, [
      0.55,
      FLOOR / 0.54,
      0.45,
    ]),
    post(-0.95, EDGE + 0.05, eave - 0.15, 0, 0.3),
    post(0.95, EDGE + 0.05, eave - 0.15, 0, 0.3),
    block('box', 'wood', [0, eave - 0.32, EDGE + 0.05], [2.2, 0.22, 0.24]),
    ...tileGable({
      at: [0, eave, -0.75],
      turn: 90,
      length: 1.9,
      run: 1.3,
      rise: 1,
      overhang: 0.55,
      ends: [true, false],
      colour: 'red',
    }),
    // A lantern hung under the porch roof.
    piece('SM_Prop_Lantern_04', [0, eave - 0.95, EDGE + 0.05]),
  ];
}

/** Where the bell tower stands. */
const TOWER = {x: 2.75, z: 2.55};

function bellTower(): Part[] {
  const {x, z} = TOWER;
  const half = 0.7;
  const top = 2.7;
  const parts: Part[] = [];
  for (const dx of [-half, half]) {
    for (const dz of [-half, half]) {
      parts.push(post(x + dx, z + dz, top, 0, 0.28));
    }
  }
  return [
    ...parts,
    // Tie beams under the roof, the bell's hung from the one across.
    block(
      'box',
      'wood',
      [x - half, top - 0.25, z],
      [0.18, 0.18, half * 2 + 0.3],
    ),
    block(
      'box',
      'wood',
      [x + half, top - 0.25, z],
      [0.18, 0.18, half * 2 + 0.3],
    ),
    block('box', 'wood', [x, top - 0.2, z], [half * 2 + 0.3, 0.14, 0.14]),
    // Its gable faces south, so the bell shows under the end of the ridge.
    ...tileGable({
      at: [x, eaveY(top, half, half + 0.35, 0.85), z],
      turn: 90,
      length: half * 2 + 0.3,
      run: half + 0.35,
      rise: 0.85,
      overhang: 0.35,
      colour: 'red',
    }),
    // The pack's bell and its striking log hang from where their pivots are.
    piece('SM_Bld_Shrine_02_Bell_01', [x, top - 0.2, z], 0, 0.42),
    piece('SM_Bld_Shrine_02_Striker_01', [x - 0.72, top - 0.15, z], 0, 0.42),
    // A low red rail round three sides.
    piece(
      'SM_Bld_Railing_03',
      [x - half, 0, z + half + 0.05],
      0,
      [0.56, 0.9, 1],
    ),
    piece(
      'SM_Bld_Railing_03',
      [x + half + 0.05, 0, z + half],
      90,
      [0.56, 0.9, 1],
    ),
  ];
}

function yard(): Part[] {
  return [
    // The flagstone path from the gate side to the steps.
    ...[0.75, 1.45, 2.15, 2.85, 3.55].map(z =>
      block('box', 'stone', [0, 0, z], [0.9, 0.05, 0.55]),
    ),
    // The incense burner on the path.
    piece('SM_Prop_Incense_Burner_02', [0, 0, 1.6], 0, 2.2),
    piece('SM_Prop_Incense_Burner_02_Sticks__01', [0, 0, 1.6], 0, 2.2),
    // Stone lanterns either side.
    piece('SM_Prop_Lantern_Stone_03', [-1.35, 0, 0.75]),
    piece('SM_Prop_Lantern_Stone_03', [1.35, 0, 0.75]),
    // Guardian statues on the corners of the veranda.
    piece('SM_Prop_Statue_02', [-3.45, 0, -0.2], 20, 0.9),
    piece('SM_Prop_Statue_02', [3.45, 0, -0.2], -20, 0.9),
    // The graves to the west, among gravel.
    piece('SM_Env_Gravel_Pile_05', [-2.6, 0, 2.4], 0, [0.6, 1, 0.6]),
    piece('SM_Prop_Gravestone_05', [-3.25, 0, 1.45], 0, 0.9),
    piece('SM_Prop_Gravestone_03', [-2.35, 0, 1.5]),
    piece('SM_Prop_Gravestone_01', [-1.65, 0, 1.6], 8),
    piece('SM_Prop_Gravestone_02', [-3.2, 0, 2.85], -6),
    piece('SM_Prop_Statue_03', [-2.4, 0, 2.95], 0, 1.2),
    piece('SM_Prop_Statue_03_Insert_01', [-2.4, 0, 2.95], 0, 1.2),
    piece('SM_Prop_Gravestone_04', [-1.65, 0, 2.85], 12),
  ];
}

const temple: BuildingRecipe = {
  key: 'temple',
  name: 'Temple',
  size: 2,
  tell: 'great tile-roofed hall with a porch over red steps, and a bell tower',
  post: [
    {x: 0.62, z: 2.6, face: 270, work: 0, seconds: 10},
    {x: -0.6, z: 2.25, face: 270, work: 1, seconds: 12},
    {x: 1.25, z: 2.2, face: 180, work: 0, seconds: 9},
  ],
  parts: [...hall(), ...porch(), ...bellTower(), ...yard()],
};

export default temple;
