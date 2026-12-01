/**
 * The granary: two timber storehouses raised high on posts, side by side with
 * their gables to the door side, and a stack of straw rice bales in the yard.
 * The posts stand on stones and carry wide boards that stop rats climbing.
 * From the game camera the twin roofs and the bales tell it apart.
 */
import {block, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

const FLOOR = 1.5;
const WALL = 2;
const WIDTH = 3.1;
const DEPTH = 3.4;
/** Where the storehouses stand: east or west of the middle, and set back. */
const OFFSET = 2.05;
const FRONT = 0;
const BACK = FRONT - DEPTH;
const MIDDLE = (FRONT + BACK) / 2;

/** The pack's timber panel walls are 2.5 m wide and 1.5 m high. */
function wall(
  name: 'SM_Bld_Wall_Block_01' | 'SM_Bld_Wall_Block_Window_01',
  x: number,
  z: number,
  turn: number,
  length: number,
): Part {
  return piece(name, [x, FLOOR, z], turn, [length / 2.5, WALL / 1.5, 1]);
}

/** A post on a footing stone, with a rat guard under the floor. */
function stilt(x: number, z: number): Part[] {
  return [
    block('drum', 'stone', [x, 0, z], [0.62, 0.2, 0.62]),
    block('drum', 'wood', [x, 0.18, z], [0.32, 1.06, 0.32]),
    block('box', 'cutwood', [x, 1.2, z], [0.7, 0.11, 0.7]),
  ];
}

/** One raised storehouse; `outer` is the side with the barred vent. */
function store(cx: number, outer: 'east' | 'west'): Part[] {
  const west = cx - WIDTH / 2;
  const east = cx + WIDTH / 2;
  const side = (at: 'east' | 'west') =>
    at === outer ? 'SM_Bld_Wall_Block_Window_01' : 'SM_Bld_Wall_Block_01';
  const parts: Part[] = [];
  for (const x of [-1.4, 0, 1.4]) {
    for (const z of [FRONT - 0.14, MIDDLE, BACK + 0.14]) {
      parts.push(...stilt(cx + x, z));
    }
  }
  parts.push(
    // The floor frame.
    block('box', 'wood', [cx, 1.31, MIDDLE], [WIDTH + 0.14, 0.2, DEPTH + 0.14]),
    wall('SM_Bld_Wall_Block_01', west, FRONT, 0, WIDTH),
    wall('SM_Bld_Wall_Block_01', east, BACK, 180, WIDTH),
    wall(side('east'), east, FRONT, 90, DEPTH),
    wall(side('west'), west, BACK, -90, DEPTH),
    // Dark inside, so no gap shows the sky through.
    block(
      'box',
      'charred',
      [cx, FLOOR, MIDDLE],
      [WIDTH - 0.3, WALL, DEPTH - 0.3],
    ),
    // A plank door, proud of the front wall.
    piece('SM_Bld_Door_02', [cx - 0.5, FLOOR, FRONT + 0.18], 0, [1, 0.86, 1]),
  );
  for (const x of [west, east]) {
    for (const z of [FRONT, BACK]) {
      parts.push(post(x, z, WALL + 0.05, FLOOR));
    }
  }
  parts.push(
    {
      roof: 'shingle',
      at: [cx, FLOOR + WALL - 0.15, MIDDLE],
      turn: 90,
      size: [DEPTH + 0.8, WIDTH + 0.6, 1.3],
      gable: 'MI_Wall_Planks_01',
    },
    // The stair to the door. Its pivot is at the foot; it climbs north.
    piece('SM_Bld_Stairs_02', [cx - 0.48, 0, 1.66], 0, [0.8, 1, 0.65]),
  );
  return parts;
}

const BALE = 0.75;

/** A rice bale lying north to south; `at` is its middle. */
function bale(x: number, y: number, z: number, kind: 1 | 2, turn = 0): Part {
  return piece(`SM_Prop_StrawBag_0${kind}`, [x, y, z], turn, BALE);
}

const granary: BuildingRecipe = {
  key: 'granary',
  name: 'Granary',
  size: 2,
  tell: 'twin storehouses on stilts and a stack of rice bales',
  parts: [
    ...store(-OFFSET, 'west'),
    ...store(OFFSET, 'east'),
    // The bale stack, four, three and two, round ends to the door side. It is
    // as wide as the gap between the stairs, to show from the game camera.
    bale(-1.03, 0.35, 2.62, 2),
    bale(-0.34, 0.35, 2.7, 1),
    bale(0.35, 0.35, 2.64, 2),
    bale(1.04, 0.35, 2.69, 1),
    bale(-0.69, 0.95, 2.66, 1),
    bale(0, 0.95, 2.62, 2),
    bale(0.69, 0.95, 2.68, 1),
    bale(-0.35, 1.55, 2.67, 2),
    bale(0.35, 1.55, 2.63, 1),
    // One more waiting to be carried in, and the tools for sorting rice.
    bale(-3.15, 0.35, 2.85, 1, 70),
    piece('SM_Prop_Winnowing_Basket_01', [-2.95, 0, 1.75], 25),
    piece('SM_Gen_Prop_Sack_Stack_01', [3.3, 0, 2.95], -12, 0.85),
    piece('SM_Prop_Basket_01', [3.35, 0, 1.9]),
  ],
};

export default granary;
