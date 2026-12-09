/**
 * Tea house: a small tea room of paper doors at the back of a tea garden,
 * under the pack's grey-blue tiles. Its doors stand slid open onto a narrow
 * veranda where the tea things are set out on a mat, and a stepping-stone
 * path runs to it past a stone basin, a lantern and a corner of bamboo. Out
 * in the open, where no roof hides it from the game camera, a red parasol
 * stands over a bench spread with red felt: the tell, and what sets it apart
 * from the castle town's shops and the headquarters' hall.
 *
 * The tea master works in the open too, facing whoever comes: the bowl is
 * rinsed at the basin, and at the hearth beside the bench, kneeling on a mat
 * behind the kettle, the water is ladled and the bowl held out with a bow
 * (`post`, and src/render/art/workClipsQuiet.ts for the motions).
 *
 * Still made by our code: the stepping stones (the pack has no flat ones),
 * the red felt on the bench and the parasol's red cloth and pole (the pack's
 * parasol is white and navy; this red is the tea house's own accent).
 */
import {bare, block, darkRoom, piece} from '../../recipes/kit.ts';
import {shoji, walls} from '../../recipes/kitCulture.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** Where the tea master kneels at the hearth, facing south, and the kettle
 * before him; and where he stands behind the basin, facing south over its
 * water, clear of the owner's banner at the corner. */
const HEARTH = {x: -0.1, z: 0.75};
const KETTLE = {x: HEARTH.x, z: HEARTH.z + 0.62};
const BASIN = {x: -0.85, z: 1.55};
const RINSE = {x: BASIN.x - 0.095, z: BASIN.z - 0.62};

/** The tea room's middle, its size, and the top of its floor. */
const ROOM_X = -0.6;
const ROOM_Z = -0.95;
const HALF_W = 1.2;
const HALF_D = 0.6;
const FLOOR = 0.35;
const WALL_HIGH = 2.1;
const FRONT = ROOM_Z + HALF_D;

function room(): Part[] {
  const run = HALF_D + 0.35;
  const rise = 0.85;
  return [
    // The floor on its sill, running out in front as a veranda.
    block(
      'box',
      'charred',
      [ROOM_X, 0, ROOM_Z + 0.25],
      [HALF_W * 2 - 0.1, FLOOR - 0.08, HALF_D * 2 + 0.4],
    ),
    piece(
      'SM_Bld_Floor_02',
      [ROOM_X - HALF_W, FLOOR - 0.1, ROOM_Z - HALF_D],
      0,
      [(HALF_W * 2) / 2.5, 1, (HALF_D * 2 + 0.55) / 2.5],
    ),
    ...walls({
      at: [ROOM_X, FLOOR, ROOM_Z],
      size: [HALF_W * 2, HALF_D * 2],
      height: WALL_HIGH,
      front: [],
      back: ['plain', 'plain'],
      left: ['lattice'],
      right: ['slats'],
    }),
    darkRoom(
      [ROOM_X, FLOOR + 0.02, ROOM_Z - 0.05],
      [HALF_W * 2 - 0.4, WALL_HIGH - 0.3, HALF_D * 2 - 0.4],
    ),
    // Paper doors across the front, slid open to the garden.
    ...shoji(
      'SM_Bld_Sliding_Door_04',
      [ROOM_X - HALF_W, FLOOR, FRONT],
      HALF_W * 2,
      WALL_HIGH,
      0,
      0.35,
    ),
    ...tileGable({
      at: [ROOM_X, eaveY(FLOOR + WALL_HIGH, HALF_D, run, rise), ROOM_Z],
      length: HALF_W * 2 + 0.5,
      run,
      rise,
      overhang: 0.38,
      colour: 'blue',
    }),
    // The tea things on a mat at the veranda's edge, a cushion by them.
    ...bare([
      piece('SM_Prop_Tea_Mat_01', [ROOM_X - 0.45, FLOOR, FRONT + 0.3], 90, 1.1),
      piece('SM_Prop_Tea_Set_01', [ROOM_X - 0.45, FLOOR, FRONT + 0.3], 90, 1.1),
      piece('SM_Prop_Pillow_04', [ROOM_X + 0.45, FLOOR, FRONT + 0.3], 6, 0.8),
    ]),
    // A lantern hung under the eave, at the corner of the veranda.
    piece('SM_Prop_Lantern_07', [ROOM_X + HALF_W - 0.15, 1.55, FRONT + 0.3]),
  ];
}

function garden(): Part[] {
  return [
    // The way in: stepping stones from the south to the veranda, round the
    // hearth.
    block('drum', 'stone', [-0.42, 0, 0.22], [0.46, 0.07, 0.36], 20),
    block('drum', 'stone', [-0.5, 0, 0.68], [0.5, 0.07, 0.38], -15),
    block('drum', 'stone', [-0.42, 0, 1.78], [0.46, 0.07, 0.4], 30),
    // The hearth in the open: a mat to kneel on, and the kettle on its stand.
    ...bare([
      piece('SM_Prop_Tea_Mat_01', [HEARTH.x, 0, HEARTH.z - 0.03], 0, 1.15),
      piece('SM_Prop_Kettle_Stand_01', [KETTLE.x, 0, KETTLE.z], 180),
      piece('SM_Prop_Kettle_01', [KETTLE.x, 0.2, KETTLE.z], 180),
    ]),
    // Where guests rinse their hands, a lantern and moss by it.
    piece('SM_Env_Moss_05', [-1.3, 0, 1.75], 30, [0.35, 0.3, 0.35]),
    piece('SM_Prop_Water_Basin_01', [BASIN.x, 0, BASIN.z], 0, 0.95),
    piece('SM_Prop_Water_Basin_01_Insert_01', [BASIN.x, 0, BASIN.z], 0, 0.95),
    piece('SM_Env_Rock_Small_10', [-1.65, 0, 1.3], 40, 0.8),
    piece('SM_Prop_Lantern_Stone_01', [-1.7, 0, 0.42], 0, 0.8),
    piece('SM_Env_Flower_02', [-1.6, 0, 1.9], 0, 0.7),
    // A corner of bamboo behind a low fence.
    piece('SM_Bld_Fence_Bamboo_02', [0.78, 0, -1.76], 0, [0.46, 0.85, 0.6]),
    piece('SM_Bld_Fence_Bamboo_02', [1.84, 0, -1.76], -90, [0.55, 0.85, 0.6]),
    piece('SM_Env_Bamboo_Single_03', [1.3, 0, -1.25], 20, 0.85),
    piece('SM_Env_Bamboo_Single_03', [1.45, 0, -0.65], 200, 0.6),
    piece('SM_Env_Bamboo_Shoots_01', [1.15, 0, -0.85], 0, 0.8),
  ];
}

/** The tell: a red parasol behind a bench under red felt, open to the
 * south so the bench stays in view under the shade. */
function teaBench(): Part[] {
  const [x, z] = [1.05, 1.42];
  // Behind the bench, low and far enough out that the eave never meets it.
  const pole = z - 0.37;
  return [
    ...bare([
      piece('SM_Prop_Bench_03', [x, 0, z], 0, [0.75, 0.85, 1.1]),
      block('box', 'vermilion', [x, 0.4, z], [1.62, 0.04, 0.66]),
      block('box', 'vermilion', [x, 0.2, z + 0.32], [1.62, 0.22, 0.02]),
      piece('SM_Prop_Tea_Set_01', [x - 0.33, 0.42, z], 90, 1.1),
      piece('SM_Prop_Pillow_01', [x + 0.43, 0.42, z], 8, 0.85),
    ]),
    block('drum', 'wood', [x + 0.03, 0, pole], [0.09, 2.18, 0.09]),
    {
      ...piece('SM_Prop_Umbrella_Top_01', [x + 0.03, 1.8, pole], 0, 0.9),
      surface: 'vermilion',
    },
  ];
}

const teaHouse: BuildingRecipe = {
  key: 'teaHouse',
  name: 'Tea house',
  size: 1,
  tell: 'red parasol over a red-felt tea bench in a tea garden',
  post: [
    {...RINSE, face: 0, work: 0, seconds: 9},
    {...HEARTH, face: 0, work: 1, seconds: 14},
    {...HEARTH, face: 0, work: 2, seconds: 9},
  ],
  parts: [...room(), ...garden(), ...teaBench()],
};

export default teaHouse;
