/**
 * The harbour. A long tile-roofed storehouse on a low stone plinth, cargo
 * standing on the ground about it, and a tall stone night lantern (joyato)
 * on its own stone base. It has no quay, no yard and no water of its own:
 * the rest of the square is left as the ground is. The game turns the
 * storehouse's door to the sea and runs a plank jetty from the yard out over
 * the real water, bent round a berth for the boat (src/render/pier.ts), made
 * of the pieces at the foot of this file.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Surface} from '../../recipes/types.ts';

/** The ground the cargo and the lantern stand on. */
const YARD = 0;
/** The top of the storehouse's plinth. */
const PLINTH = 0.3;

/** What the game needs to know to lay the jetty, in metres: how far from
 * the middle of the square it starts, and how wide its planks are. */
export const HARBOUR = {start: 2.2, pierWide: 2.2} as const;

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

/** How far everything stands toward the sea from where the first design,
 * with a quay to the north, had it. */
const SHIFT = 3.35;

/** The storehouse: white plaster over dark boards, as on a kura. */
const STORE = {x: -1.7, z: -3.65 + SHIFT, width: 7, depth: 3.5};
const FRONT = STORE.z + STORE.depth / 2;
const BAY = STORE.width / 3;

const store: Part[] = [
  // Stone under it, on down where the ground falls away.
  block(
    'box',
    'stone',
    [STORE.x, -2.4, STORE.z],
    [STORE.width + 0.7, 2.4 + PLINTH, STORE.depth + 0.7],
  ),
  ...house({
    at: [STORE.x, PLINTH, STORE.z],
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
      [STORE.x - STORE.width / 2 + BAY * i, PLINTH, FRONT + 0.14],
      0,
      [BAY / 2.5, 0.8, 1],
    ),
  ),
  piece(
    'SM_Bld_Wall_Block_01',
    [STORE.x + STORE.width / 2 + 0.14, PLINTH, FRONT],
    90,
    [STORE.depth / 2.5, 0.8, 1],
  ),
  piece(
    'SM_Bld_Wall_Block_01',
    [STORE.x - STORE.width / 2 - 0.14, PLINTH, FRONT - STORE.depth],
    -90,
    [STORE.depth / 2.5, 0.8, 1],
  ),
  piece(
    'SM_Bld_Wall_Block_01',
    [STORE.x + STORE.width / 2, PLINTH, STORE.z - STORE.depth / 2 - 0.14],
    180,
    [STORE.width / 2.5, 0.8, 1],
  ),
  // A dyed awning over the loading door.
  piece('SM_Bld_Awning_01', [STORE.x, PLINTH + 2.05, FRONT + 0.1]),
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
    block('box', 'stone', [x, YARD, z], [half * 2, high, half * 2]),
    // On down, where the ground falls away.
    block(
      'box',
      'stone',
      [x, -2.4, z],
      [half * 2 + out * 2, 2.4, half * 2 + out * 2],
    ),
    ...corners.flatMap(([dx, dz, turn]): Part[] => [
      stoneFace([x + dx, YARD, z + dz], turn, half * 2, high, out),
      piece('SM_Bld_Wall_Slope_Corner_02', [x + dx, YARD, z + dz], turn, [
        out / 1.34,
        high / 3,
        out / 1.34,
      ]),
    ]),
    block('box', 'stone', [x, YARD + high, z], [1.34, 0.14, 1.34]),
    piece('SM_Prop_Lantern_Stone_03', [x, YARD + high + 0.14, z], 0, 2.5),
  ];
}

/** Rice, sake and boxed goods waiting for a boat. */
const cargo: Part[] = [
  // Rice bales by the west end of the storehouse.
  piece('SM_Prop_StrawBag_Pile_01', [-4.55, YARD, -0.85 + SHIFT], 8, 0.9),
  piece('SM_Prop_Sake_Barrel_Stack_01', [0.55, YARD, -1.05 + SHIFT], -6),
  // East of the storehouse, stacked goods.
  piece('SM_Gen_Prop_Crate_02', [3.1, YARD, -4.7 + SHIFT], 6),
  piece('SM_Gen_Prop_Crate_02', [4.25, YARD, -4.75 + SHIFT], -4),
  piece('SM_Gen_Prop_Crate_02', [3.65, YARD + 0.88, -4.72 + SHIFT], 14),
  piece('SM_Gen_Prop_Crate_02', [4.35, YARD, -3.25 + SHIFT], 82, 0.85),
  piece('SM_Prop_Barrel_01', [5.12, YARD, -1.9 + SHIFT], 40),
  piece('SM_Gen_Prop_Rope_02', [-3.6, YARD, -0.6 + SHIFT], 0, 0.5),
];

const banner: Part = {flag: true, at: [2.15, YARD, -0.3 + SHIFT], height: 3.6};

const harbour: BuildingRecipe = {
  key: 'harbour',
  name: 'Harbour',
  size: 3,
  tell: 'a storehouse and a tall stone night lantern by a bent jetty on the sea',
  noFooting: true,
  parts: [...store, ...nightLantern(3.9, -0.95 + SHIFT), ...cargo, banner],
};

export default harbour;

/** How long one piece of the jetty's deck is, in metres. */
export const PIER_PIECE = 0.75;

/**
 * A stretch of the jetty: three weathered boards on two beams, its top at
 * the floor of the model and its middle at the origin, running north to
 * south. No two boards are alike: each `kind` has its own lengths, shades
 * and lie, and the game lays the kinds in no order.
 */
export const PIER_DECK_KINDS = 4;
export function pierDeck(kind: number): Part[] {
  // Each board: how far its ends stand out past the planking's width to the
  // west and to the east, its turn, how proud it stands, and its shade.
  const boards: readonly (readonly [
    number,
    number,
    number,
    number,
    Surface,
  ])[][] = [
    [
      [0.1, -0.06, 1.5, 0, 'earth'],
      [-0.05, 0.16, -1, 0.012, 'mud'],
      [0.04, 0.02, 0.5, -0.006, 'earth'],
    ],
    [
      [-0.08, 0.05, -2, 0.008, 'mud'],
      [0.14, 0.1, 0.8, 0, 'wood'],
      [0, -0.1, -0.6, 0.014, 'earth'],
    ],
    [
      [0.06, 0.12, 0.4, -0.004, 'earth'],
      [0.18, -0.04, 2.2, 0.01, 'earth'],
      [-0.1, 0.03, -1.4, 0, 'mud'],
    ],
    [
      [0, 0.2, -0.8, 0.006, 'mud'],
      [-0.06, -0.08, 1, 0.016, 'earth'],
      [0.12, 0.06, -2.4, 0, 'wood'],
    ],
  ];
  const wide = PIER_PIECE / 3;
  return [
    ...boards[kind % boards.length]!.map(
      ([west, east, turn, proud, surface], i) =>
        block(
          'box',
          surface,
          [(east - west) / 2, -0.09 + proud, (i - 1) * wide],
          [HARBOUR.pierWide + west + east, 0.09, wide - 0.035],
          turn,
        ),
    ),
    ...[-0.8, 0.8].map(x =>
      block('box', 'charred', [x, -0.24, 0], [0.18, 0.15, PIER_PIECE + 0.02]),
    ),
  ];
}

/** The head of a pile that boats tie up to, the deck's top at the floor of
 * the model: dark with weather, bound with old rope. */
export function pierPost(): Part[] {
  return [
    block('drum', 'earth', [0, -0.3, 0], [0.3, 0.74, 0.3]),
    block('drum', 'mud', [0, 0.14, 0], [0.35, 0.12, 0.35]),
    block('drum', 'charred', [0, 0.44, 0], [0.24, 0.03, 0.24]),
  ];
}

/** The rest of a pile, a metre high: the game stretches it down to the
 * bed. */
export function pierShaft(): Part[] {
  return [block('drum', 'earth', [0, 0, 0], [0.3, 1, 0.3])];
}
