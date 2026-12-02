/**
 * The castle, the fort's top upgrade on the same two tiles. The palisade and
 * mound become a battered stone base with a gate in its south face, and the
 * one-room keep becomes a three-storey tower. Every roof is laid from the
 * pack's own tiles (`roofKit.ts`): tile slopes, curled eave skirts, ridge
 * caps and gable boards, with a gable over the gate and a gilt horn at each
 * end of the top ridge, as in the pack's own castle. Only the gilt of the
 * horns is not the pack's own material: the export left it black.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** Half the width across the top of the stone base. */
const TOP = 3.1;
/** The stone base's height: the pack's low sloped wall. */
const BASE = 3;
/**
 * How much of the pack's slope is kept, so the foot of the base stays inside
 * the footprint: it reaches 0.8 m past the top edge.
 */
const BATTER = 0.6;
/** Half the gap in the south face, where the gate stands. */
const GATE = 1.2;

/**
 * A run of the pack's sloped stone, 2.5 m long as it comes. `x` and `z` are
 * the left end of its top edge seen from outside; the slope falls outward.
 */
function slope(x: number, z: number, turn: number, length: number): Part {
  return piece('SM_Bld_Wall_Slope_02', [x, 0, z], turn, [
    length / 2.5,
    1,
    BATTER,
  ]);
}

function corner(x: number, z: number, turn: number): Part {
  return piece('SM_Bld_Wall_Slope_Corner_02', [x, 0, z], turn, [
    BATTER,
    1,
    BATTER,
  ]);
}

/** The cut end of the stone on one side of the gate. */
function jamb(x: number): Part {
  return piece('SM_Bld_Wall_Slope_Edge_02', [x, 0, TOP], 0, [1, 1, BATTER]);
}

function stoneBase(): Part[] {
  const half = TOP;
  const side = TOP - GATE;
  return [
    // The fill behind the stone faces, and the trodden court on top.
    block(
      'box',
      'stone',
      [0, 0, 0],
      [TOP * 2 - 0.1, BASE - 0.04, TOP * 2 - 0.1],
    ),
    block('box', 'earth', [0, BASE - 0.04, 0], [TOP * 2, 0.05, TOP * 2]),
    slope(-TOP, TOP, 0, side),
    slope(GATE, TOP, 0, side),
    jamb(-GATE),
    jamb(GATE),
    slope(TOP, TOP, 90, half),
    slope(TOP, 0, 90, half),
    slope(TOP, -TOP, 180, half),
    slope(0, -TOP, 180, half),
    slope(-TOP, -TOP, -90, half),
    slope(-TOP, 0, -90, half),
    corner(-TOP, TOP, 0),
    corner(TOP, TOP, 90),
    corner(TOP, -TOP, 180),
    corner(-TOP, -TOP, -90),
  ];
}

/** Two shut plank doors between heavy posts, under a small hood. */
function gate(): Part[] {
  const face = TOP + 0.08;
  return [
    // Trodden earth up to the doors.
    block('box', 'earth', [0, 0, TOP + 0.4], [2.3, 0.03, 0.95]),
    // Three wide steps up the stone to the doors.
    ...[0, 1, 2].map(k =>
      piece(
        'SM_Bld_Steps_02',
        [0, k * 0.5, TOP + 0.45 - k * 0.3],
        0,
        [0.8, 0.95, 0.38],
      ),
    ),
    // The pack hangs each leaf from its inner edge, a little above its middle.
    piece('SM_Bld_Gate_Dobei_03_Door_L', [0, 1.34, face]),
    piece('SM_Bld_Gate_Dobei_03_Door_R', [0, 1.34, face]),
    post(-GATE, TOP + 0.35, 2.6, 0, 0.75),
    post(GATE, TOP + 0.35, 2.6, 0, 0.75),
    block('box', 'wood', [0, 2.46, TOP + 0.25], [2.8, 0.56, 0.5]),
    ...tileGable({
      at: [0, 2.7, TOP + 0.3],
      length: 3.2,
      run: 0.7,
      rise: 0.7,
      overhang: 0.5,
    }),
  ];
}

/** A storey's walls without the code roof the kit would add. */
function storey(spec: Omit<Parameters<typeof house>[0], 'rise'>): Part[] {
  return house({...spec, rise: 1}).filter(part => !('roof' in part));
}

function keep(): Part[] {
  // Each storey's roof starts a little under the top of its walls, with its
  // eave line just outside them, so no wall shows above the tiles.
  return [
    // The wide first storey, ridge along the front.
    ...storey({
      at: [0, BASE, 0],
      size: [5.4, 4.4],
      height: 2.6,
      front: ['slats', 'plain', 'slats'],
      back: ['plain', 'slats', 'plain'],
      left: ['slats', 'plain'],
      right: ['plain', 'slats'],
    }),
    ...tileGable({
      at: [0, eaveY(BASE + 2.6, 2.2, 2.55, 1.6), 0],
      length: 6.4,
      run: 2.55,
      rise: 1.6,
      overhang: 1,
    }),
    // The gable that breaks the front of the first roof, over the gate.
    ...tileGable({
      at: [0, eaveY(BASE + 2.6, 2.2, 2.55, 1.6) - 0.1, 1.8],
      turn: 90,
      length: 3,
      run: 1.3,
      rise: 1.2,
      overhang: 0.8,
      ends: [true, false],
    }),
    // The second storey, narrower.
    ...storey({
      at: [0, 5.6, -0.1],
      size: [3.6, 3],
      height: 2.5,
      front: ['plain', 'window', 'plain'],
      back: ['plain', 'window', 'plain'],
      left: ['plain', 'window', 'plain'],
      right: ['plain', 'window', 'plain'],
    }),
    ...tileGable({
      at: [0, eaveY(8.1, 1.5, 1.85, 1.35), -0.1],
      length: 4.6,
      run: 1.85,
      rise: 1.35,
      overhang: 0.9,
    }),
    // The lord's room at the top.
    ...storey({
      at: [0, 8.1, -0.1],
      size: [2.5, 2],
      height: 2.3,
      front: ['slats'],
      back: ['slats'],
      left: ['slats'],
      right: ['slats'],
    }),
    ...tileGable({
      at: [0, eaveY(10.4, 1, 1.35, 1.25), -0.1],
      length: 3.7,
      run: 1.35,
      rise: 1.25,
      overhang: 0.8,
    }),
  ];
}

/** The pack's gilt horn on one end of the top ridge, curving up and out. */
function horn(side: 1 | -1): Part {
  return {
    piece: 'SM_Bld_Ornament_01',
    at: [side * 1.7, 11.7, -0.1],
    turn: side === 1 ? 180 : 0,
    scale: 0.5,
    // The export left the pack's gold black.
    surface: 'straw',
  };
}

/** What stands on the court round the keep, in the pack's own props. */
function yard(): Part[] {
  return [
    piece('SM_Prop_Brazier_01', [-2.45, BASE, 2.65]),
    piece('SM_Prop_Brazier_01', [2.45, BASE, 2.65]),
    piece('SM_Prop_Lantern_06', [-2.6, BASE, -2.6], 30),
    piece('SM_Prop_Lantern_06', [2.6, BASE, -2.6], -30),
    piece('SM_Prop_Barrel_01', [2.55, BASE, 0.2]),
    piece('SM_Prop_Barrel_02', [2.55, BASE, -0.7]),
  ];
}

const castle: BuildingRecipe = {
  key: 'castle',
  name: 'Castle',
  size: 2,
  tell: 'tall three-roofed keep on a stone base',
  parts: [
    ...stoneBase(),
    ...gate(),
    ...keep(),
    horn(1),
    horn(-1),
    ...yard(),
    // The lord's banners on both sides of the gate.
    {flag: true, at: [-1.85, 0, 3.9], turn: 180, height: 4.8},
    {flag: true, at: [1.85, 0, 3.9], height: 4.8},
  ],
};

export default castle;
