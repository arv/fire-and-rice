/**
 * The harbour. A stone quay stands along the seaward side of the square,
 * with a long tile-roofed storehouse, cargo, and a tall stone night lantern
 * (joyato) on its own stone base at its east end. The landward half of the
 * square is left as the ground is. It has no water of its own. The game
 * turns the quay's front to the sea and runs a plank pier from it out over
 * the real water (src/render/pier.ts), made of the pieces at the foot of
 * this file, with the boats moored beside it.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** How high the quay and the jetty deck stand over the ground. */
const DECK = 0.6;
/** The quay's front edge, where the pier starts. */
const EDGE = 5.55;

/** What the game needs to know to lay the pier, in metres. */
export const HARBOUR = {front: EDGE, deck: DECK, pierWide: 1.6} as const;

/**
 * A face of the pack's sloped stone wall, which leans out toward the side it
 * faces. `at` is the left end of its top edge as seen from outside, on the
 * ground; `out` is how far its foot stands out.
 */
function stoneFace(
  at: readonly [number, number, number],
  turn: number,
  length: number,
  height: number,
  out: number,
): Part {
  return piece('SM_Bld_Wall_Slope_02', at, turn, [
    length / 2.5,
    height / 3,
    out / 1.34,
  ]);
}

/**
 * Faces side by side along one wall of the quay, so that none is stretched
 * far past the pack's own 2.5 m. `from` is the left end seen from outside.
 */
function stoneWall(
  from: readonly [number, number],
  turn: number,
  length: number,
): Part[] {
  const count = Math.round(length / 2.2);
  const each = length / count;
  const radians = (turn * Math.PI) / 180;
  return Array.from({length: count}, (_, i) =>
    stoneFace(
      [
        from[0] + Math.cos(radians) * each * i,
        0,
        from[1] - Math.sin(radians) * each * i,
      ],
      turn,
      each,
      DECK - 0.04,
      FOOT,
    ),
  );
}

/** Half the quay's width at the top, and its landward edge. */
const SIDE = 5.55;
const BACK = EDGE - 5.75;
/** How far everything on the quay stands from where the first design, with
 * its quay to the north, had it. */
const SHIFT = 5.35;
/** How far the foot of the quay's walls stands out. */
const FOOT = 0.38;

/** The quay: a stone-faced bank with a trodden top and a stone rim. */
function quay(): Part[] {
  const middle = (EDGE + BACK) / 2;
  const deep = EDGE - BACK;
  const wall = DECK - 0.04;
  const rim = (x: number, z: number, width: number, depth: number): Part =>
    block('box', 'stone', [x, DECK - 0.1, z], [width, 0.14, depth]);
  return [
    block('box', 'earth', [0, 0, middle], [SIDE * 2, DECK, deep]),
    rim(0, EDGE - 0.15, SIDE * 2 + 0.04, 0.3),
    rim(0, BACK + 0.12, SIDE * 2 + 0.04, 0.24),
    rim(-SIDE + 0.12, middle, 0.24, deep),
    rim(SIDE - 0.12, middle, 0.24, deep),
    // The ground falls away to the sea: stone goes on down under the walls.
    block(
      'box',
      'stone',
      [0, -2.4, middle],
      [SIDE * 2 + FOOT * 2, 2.4, deep + FOOT * 2],
    ),
    // Stone on every side, since the game may turn the harbour any way.
    ...stoneWall([-SIDE, EDGE], 0, SIDE * 2),
    ...stoneWall([SIDE, EDGE], 90, deep),
    ...stoneWall([SIDE, BACK], 180, SIDE * 2),
    ...stoneWall([-SIDE, BACK], -90, deep),
    ...(
      [
        [-SIDE, EDGE, 0],
        [SIDE, EDGE, 90],
        [SIDE, BACK, 180],
        [-SIDE, BACK, 270],
      ] as const
    ).map(([x, z, turn]) =>
      piece('SM_Bld_Wall_Slope_Corner_02', [x, 0, z], turn, [
        FOOT / 1.34,
        wall / 3,
        FOOT / 1.34,
      ]),
    ),
  ];
}

/** The storehouse: white plaster over dark boards, as on a kura. */
const STORE = {x: -1.7, z: -3.65 + SHIFT, width: 7, depth: 3.5};
const FRONT = STORE.z + STORE.depth / 2;
const BAY = STORE.width / 3;

const store: Part[] = [
  ...house({
    at: [STORE.x, DECK, STORE.z],
    size: [STORE.width, STORE.depth],
    height: 2.8,
    front: ['plain', 'door', 'plain'],
    back: ['plain', 'plain', 'plain'],
    left: ['plain'],
    right: ['plain'],
    roof: 'tile',
    rise: 1.9,
    eaves: [0.6, 0.55],
  }),
  // The boarded lower walls, either side of the door and round both ends.
  ...[0, 2].map(i =>
    piece(
      'SM_Bld_Wall_Block_01',
      [STORE.x - STORE.width / 2 + BAY * i, DECK, FRONT + 0.14],
      0,
      [BAY / 2.5, 0.8, 1],
    ),
  ),
  piece(
    'SM_Bld_Wall_Block_01',
    [STORE.x + STORE.width / 2 + 0.14, DECK, FRONT],
    90,
    [STORE.depth / 2.5, 0.8, 1],
  ),
  piece(
    'SM_Bld_Wall_Block_01',
    [STORE.x - STORE.width / 2 - 0.14, DECK, FRONT - STORE.depth],
    -90,
    [STORE.depth / 2.5, 0.8, 1],
  ),
  piece(
    'SM_Bld_Wall_Block_01',
    [STORE.x + STORE.width / 2, DECK, STORE.z - STORE.depth / 2 - 0.14],
    180,
    [STORE.width / 2.5, 0.8, 1],
  ),
  // A dyed awning over the loading door.
  piece('SM_Bld_Awning_01', [STORE.x, DECK + 2.05, FRONT + 0.1]),
];

/** The tall night lantern that boats steer home by. */
function nightLantern(x: number, z: number): Part[] {
  // Half the width of the base's top, its height, and its batter.
  const half = 0.58;
  const high = 1.35;
  const out = 0.34;
  const corners = [
    [-half, half, 0],
    [half, half, 90],
    [half, -half, 180],
    [-half, -half, 270],
  ] as const;
  return [
    block('box', 'stone', [x, DECK, z], [half * 2, high, half * 2]),
    ...corners.flatMap(([dx, dz, turn]): Part[] => [
      stoneFace([x + dx, DECK, z + dz], turn, half * 2, high, out),
      piece('SM_Bld_Wall_Slope_Corner_02', [x + dx, DECK, z + dz], turn, [
        out / 1.34,
        high / 3,
        out / 1.34,
      ]),
    ]),
    block('box', 'stone', [x, DECK + high, z], [1.34, 0.14, 1.34]),
    piece('SM_Prop_Lantern_Stone_03', [x, DECK + high + 0.14, z], 0, 2.5),
  ];
}

/** Rice, sake and boxed goods waiting for a boat. */
const cargo: Part[] = [
  // Rice bales by the west end of the storehouse.
  piece('SM_Prop_StrawBag_Pile_01', [-4.55, DECK, -0.85 + SHIFT], 8, 0.9),
  piece('SM_Prop_Sake_Barrel_Stack_01', [0.55, DECK, -1.05 + SHIFT], -6),
  // East of the storehouse, stacked goods.
  piece('SM_Gen_Prop_Crate_02', [3.1, DECK, -4.7 + SHIFT], 6),
  piece('SM_Gen_Prop_Crate_02', [4.25, DECK, -4.75 + SHIFT], -4),
  piece('SM_Gen_Prop_Crate_02', [3.65, DECK + 0.88, -4.72 + SHIFT], 14),
  piece('SM_Gen_Prop_Crate_02', [4.35, DECK, -3.25 + SHIFT], 82, 0.85),
  piece('SM_Prop_Barrel_01', [5.12, DECK, -1.9 + SHIFT], 40),
  piece('SM_Gen_Prop_Rope_02', [-3.6, DECK, -0.6 + SHIFT], 0, 0.5),
];

const banner: Part = {flag: true, at: [2.15, DECK, -0.3 + SHIFT], height: 3.6};

const harbour: BuildingRecipe = {
  key: 'harbour',
  name: 'Harbour',
  size: 3,
  tell: 'a stone quay with a tall stone night lantern, and a pier on the sea',
  noFooting: true,
  parts: [
    ...quay(),
    ...store,
    ...nightLantern(3.9, -0.95 + SHIFT),
    ...cargo,
    banner,
  ],
};

export default harbour;

/** How long one piece of the pier's deck is, in metres. */
export const PIER_PIECE = 0.72;

/** A stretch of the pier: two boards on two beams, its top at the floor of
 * the model and its middle at the origin, running north to south. */
export function pierDeck(): Part[] {
  return [
    ...[-1, 1].map(side =>
      block(
        'box',
        side < 0 ? 'wood' : 'earth',
        [0, -0.1, (side * PIER_PIECE) / 4],
        [HARBOUR.pierWide + (side < 0 ? 0 : 0.1), 0.1, PIER_PIECE / 2 - 0.04],
      ),
    ),
    ...[-0.55, 0.55].map(x =>
      block('box', 'charred', [x, -0.24, 0], [0.16, 0.14, PIER_PIECE + 0.02]),
    ),
  ];
}

/** The head of a pile that boats tie up to, the deck's top at the floor of
 * the model: bound with rope, and capped. */
export function pierPost(): Part[] {
  return [
    block('drum', 'wood', [0, -0.3, 0], [0.26, 0.72, 0.26]),
    block('drum', 'straw', [0, 0.17, 0], [0.3, 0.1, 0.3]),
    block('drum', 'cutwood', [0, 0.42, 0], [0.22, 0.04, 0.22]),
  ];
}

/** The rest of a pile, a metre high: the game stretches it down to the
 * bed. */
export function pierShaft(): Part[] {
  return [block('drum', 'wood', [0, 0, 0], [0.26, 1, 0.26])];
}
