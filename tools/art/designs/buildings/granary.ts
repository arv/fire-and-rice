/**
 * The granary: a pair of timber storehouses raised high on posts, side by
 * side with their brown-tiled gables to the door side. That pair is the
 * outline. The west one is reached by a stair with a hand rail, the east one
 * by a ladder that is taken in at night, as was done against rats. The posts
 * stand on stones and carry wide boards that stop rats climbing.
 *
 * The work shows in the yard: rice bales stacked between the stairs, a
 * winnowing machine with its basket and a threshing comb to the west, and
 * the bales and sacks still to be carried up to the east.
 *
 * From the pack: the walls, door, floors, posts, stair, rail, ladder, the
 * tiled roofs (`roofKit.ts`, `red`), the bales, sacks, baskets and tools. Made
 * by our code, where the pack has nothing: the footing stones and rat guards,
 * and the winnowing machine (the pack has only the basket).
 */
import {bare, block, darkRoom, piece, post} from '../../recipes/kit.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The storehouses' floor, high enough that a person walks under it. */
const FLOOR = 1.75;
const WALL = 2.05;
const WIDTH = 2.7;
const DEPTH = 3.3;
/** Where the storehouses stand: east or west of the middle, and set back. */
const OFFSET = 2.05;
const FRONT = -0.15;
const BACK = FRONT - DEPTH;
const MIDDLE = (FRONT + BACK) / 2;
/** The roof: its run from ridge to eave, and its rise. Steep, as the
 * style asks. */
const RUN = WIDTH / 2 + 0.35;
const RISE = 1.55;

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
  const guard = FLOOR - 0.42;
  return [
    block('drum', 'stone', [x, 0, z], [0.6, 0.18, 0.6]),
    piece('SM_Bld_Wall_Block_Pillar_01', [x, 0.16, z], 0, [
      1,
      (FLOOR - 0.33) / 1.52,
      1,
    ]),
    block('box', 'cutwood', [x, guard, z], [0.72, 0.1, 0.72]),
  ];
}

/** One raised storehouse; `outer` is the side with the barred vent. */
function store(cx: number, outer: 'east' | 'west'): Part[] {
  const west = cx - WIDTH / 2;
  const east = cx + WIDTH / 2;
  const side = (at: 'east' | 'west') =>
    at === outer ? 'SM_Bld_Wall_Block_Window_01' : 'SM_Bld_Wall_Block_01';
  const parts: Part[] = [];
  for (const x of [-1.15, 0, 1.15]) {
    for (const z of [FRONT - 0.1, MIDDLE, BACK + 0.1]) {
      parts.push(...stilt(cx + x, z));
    }
  }
  // The floor: the pack's boarded floor on a frame of beams, with a landing
  // standing out in front of the door.
  const landing = 0.75;
  parts.push(
    block(
      'box',
      'wood',
      [cx, FLOOR - 0.33, MIDDLE],
      [WIDTH + 0.12, 0.2, DEPTH + 0.12],
    ),
    piece('SM_Bld_Floor_02', [west - 0.15, FLOOR - 0.01, BACK - 0.15], 0, [
      (WIDTH + 0.3) / 2.5,
      1,
      (DEPTH + 0.15 + landing) / 2.5,
    ]),
    wall('SM_Bld_Wall_Block_01', west, FRONT, 0, WIDTH),
    wall('SM_Bld_Wall_Block_01', east, BACK, 180, WIDTH),
    wall(side('east'), east, FRONT, 90, DEPTH),
    wall(side('west'), west, BACK, -90, DEPTH),
    // Dark inside, so no gap shows the sky through.
    darkRoom([cx, FLOOR, MIDDLE], [WIDTH - 0.3, WALL, DEPTH - 0.3]),
    // A plank door, proud of the front wall.
    piece('SM_Bld_Door_02', [cx - 0.5, FLOOR, FRONT + 0.14], 0, [1, 0.9, 1]),
  );
  for (const x of [west, east]) {
    for (const z of [FRONT, BACK]) {
      parts.push(post(x, z, WALL + 0.05, FLOOR));
    }
  }
  parts.push(
    ...tileGable({
      at: [cx, eaveY(FLOOR + WALL, WIDTH / 2, RUN, RISE), MIDDLE],
      turn: 90,
      length: DEPTH + 0.9,
      run: RUN,
      rise: RISE,
      overhang: 0.3,
      colour: 'red',
    }),
  );
  return parts;
}

/** The stair up to the west store's landing, with its hand rail. */
function stair(cx: number): Part[] {
  const foot = FRONT + 0.75 + 2.1;
  const scale = [0.8, FLOOR / 1.52, 0.83] as const;
  return [
    piece('SM_Bld_Stairs_02', [cx - 0.48, 0.1, foot], 0, scale),
    piece('SM_Bld_Stairs_02_Railing_01', [cx - 0.46, 0, foot - 0.15], 0, [
      1,
      scale[1] * 0.95,
      scale[2],
    ]),
  ];
}

/** The ladder up to the east store, leaning on its landing. */
function ladder(cx: number): Part {
  return {
    piece: 'SM_Prop_Ladder_01',
    at: [cx, 0, FRONT + 0.75 + 0.95],
    tilt: [-24, 0],
    scale: [1, 0.73, 1],
  };
}

/**
 * The winnowing machine (tōmi): a hopper over a wooden body, a round fan case
 * at one end turned by a crank, and the chute the clean rice runs out of. The
 * pack has no such machine, so it is ours. `x` and `z` are its middle.
 */
function winnower(x: number, z: number): Part[] {
  const body = 0.55;
  return [
    // Legs, body and the chute out of its south side.
    ...[-0.36, 0.36].flatMap(dx =>
      [-0.18, 0.18].map(dz =>
        block('box', 'wood', [x + dx, 0, z + dz], [0.07, body, 0.07]),
      ),
    ),
    block('box', 'wood', [x, body, z], [0.9, 0.4, 0.44]),
    {
      ...block(
        'box',
        'wood',
        [x + 0.1, body - 0.05, z + 0.3],
        [0.24, 0.05, 0.3],
      ),
      tilt: [22, 0],
    },
    // The hopper, wide at the top.
    block('box', 'wood', [x + 0.12, body + 0.4, z], [0.32, 0.12, 0.3]),
    block('box', 'wood', [x + 0.12, body + 0.52, z], [0.46, 0.2, 0.42]),
    // The round fan case at the west end, and its crank.
    {
      ...block(
        'drum',
        'earth',
        [x - 0.45, body + 0.25, z - 0.22],
        [0.72, 0.44, 0.72],
      ),
      tilt: [90, 0],
    },
    {
      ...block(
        'drum',
        'wood',
        [x - 0.45, body + 0.25, z + 0.22],
        [0.08, 0.1, 0.08],
      ),
      tilt: [90, 0],
    },
    block('box', 'wood', [x - 0.45, body + 0.25, z + 0.33], [0.05, 0.3, 0.04]),
  ];
}

const BALE = 0.72;

/** A rice bale lying north to south; `at` is its middle. */
function bale(x: number, y: number, z: number, kind: 1 | 2, turn = 0): Part {
  return piece(`SM_Prop_StrawBag_0${kind}`, [x, y, z], turn, BALE);
}

const granary: BuildingRecipe = {
  key: 'granary',
  name: 'Granary',
  size: 2,
  tell: 'twin red-roofed storehouses high on stilts, a stair and a ladder',
  parts: [
    ...store(-OFFSET, 'west'),
    ...store(OFFSET, 'east'),
    ...stair(-OFFSET),
    ladder(OFFSET),
    ...bare([
      // The bale stack between them, four, three and two, round ends to the
      // door side.
      bale(-1.0, 0.34, 2.75, 2),
      bale(-0.33, 0.34, 2.82, 1),
      bale(0.34, 0.34, 2.76, 2),
      bale(1.01, 0.34, 2.8, 1),
      bale(-0.67, 0.92, 2.78, 1),
      bale(0, 0.92, 2.74, 2),
      bale(0.67, 0.92, 2.8, 1),
      bale(-0.34, 1.5, 2.79, 2),
      bale(0.34, 1.5, 2.75, 1),
      // West: the rice is cleaned here before it goes up.
      ...winnower(-3.05, 3.3),
      piece('SM_Prop_Winnowing_Basket_01', [-1.75, 0, 3.55], 25),
      piece('SM_Prop_Threshing_Comb_01', [-3.55, 0, 1.75], 80, 0.9),
      piece('SM_Gen_Prop_Sack_03', [-2.35, 0, 3.6], 30),
      // East: bales and sacks waiting under the store, and its baskets.
      piece('SM_Prop_StrawBag_Pile_01', [2.6, 0, 3.05], -90, 0.7),
      piece('SM_Gen_Prop_Sack_Stack_01', [3.55, 0, 1.6], -12, 0.85),
      piece('SM_Prop_Basket_01', [1.35, 0, 1.25]),
      piece('SM_Prop_Basket_04', [3.65, 0, 2.55], -30),
      piece('SM_Prop_Broom_01', [-0.75, 1.32, 0.3], 0, 1),
    ]),
  ],
};

export default granary;
