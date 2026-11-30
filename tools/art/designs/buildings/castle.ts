/**
 * The castle, the fort's top upgrade on the same two tiles. The palisade and
 * mound become a battered stone base with a gate in its south face, and the
 * one-room keep becomes a three-storey tower with stacked shingle roofs, a
 * gable over the front and a gilt fish at each end of the top ridge.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Vec3} from '../../recipes/types.ts';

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
    // The pack hangs each leaf from its inner edge, a little above its middle.
    piece('SM_Bld_Gate_Dobei_03_Door_L', [0, 1.34, face]),
    piece('SM_Bld_Gate_Dobei_03_Door_R', [0, 1.34, face]),
    post(-GATE, TOP + 0.35, 2.6, 0, 0.75),
    post(GATE, TOP + 0.35, 2.6, 0, 0.75),
    block('box', 'wood', [0, 2.46, TOP + 0.25], [2.8, 0.56, 0.5]),
    {roof: 'shingle', at: [0, 2.96, TOP + 0.35], size: [3.1, 1.05, 0.45]},
  ];
}

function keep(): Part[] {
  return [
    // The wide first storey.
    ...house({
      at: [0, BASE, 0],
      size: [5.4, 4.6],
      height: 2.3,
      front: ['slats', 'plain', 'slats'],
      back: ['plain', 'slats', 'plain'],
      left: ['slats', 'plain'],
      right: ['plain', 'slats'],
      roof: 'shingle',
      rise: 1.4,
      eaves: [0.55, 0.7],
      gable: 'MI_Wall_01',
    }),
    // The gable that breaks the front of the first roof, facing the gate.
    {
      roof: 'shingle',
      at: [0, 5.35, 2.05],
      turn: 90,
      size: [2.1, 2.7, 1.25],
      gable: 'MI_Wall_01',
    },
    // The second storey turns its ridge, so its own gable faces the front.
    ...house({
      at: [0, 5.5, -0.1],
      size: [3.6, 3],
      height: 2.35,
      front: ['plain', 'window', 'plain'],
      back: ['plain', 'window', 'plain'],
      left: ['plain', 'window', 'plain'],
      right: ['plain', 'window', 'plain'],
      roof: 'shingle',
      rise: 1.25,
      eaves: [0.55, 0.65],
      ridge: 'z',
      gable: 'MI_Wall_01',
    }),
    // The lord's room at the top.
    ...house({
      at: [0, 8.1, -0.1],
      size: [2.4, 2],
      height: 1.9,
      front: ['slats'],
      back: ['slats'],
      left: ['slats'],
      right: ['slats'],
      roof: 'shingle',
      rise: 1.3,
      eaves: [0.6, 0.65],
      gable: 'MI_Wall_01',
    }),
  ];
}

/**
 * A gilt fish on one end of the top ridge, its tail up. The export left the
 * pack's gold black, so it takes a plain golden surface.
 */
function gilt(at: Vec3, turn: number): Part {
  return {
    piece: 'SM_Bld_Ornament_04',
    at,
    turn,
    scale: 0.55,
    surface: 'straw',
  };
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
    gilt([-1.5, 11.15, -0.1], 90),
    gilt([1.5, 11.15, -0.1], -90),
    // The lord's banners on both sides of the gate.
    {flag: true, at: [-1.85, 0, 3.9], turn: 180, height: 4.8},
    {flag: true, at: [1.85, 0, 3.9], height: 4.8},
  ],
};

export default castle;
