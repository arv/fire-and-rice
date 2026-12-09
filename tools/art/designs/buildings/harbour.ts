/**
 * The harbour. A big two-tone storehouse (white plaster over dark boards, as
 * on a kura) under a roof of the pack's blue tiles, with a gable that juts
 * over its loading door. Beside it the feature: a timber derrick crane
 * swinging a crate out over where the jetty starts. Cargo stands about, and
 * a tall stone night lantern on its own stone base.
 *
 * It has no quay, no yard and no water of its own: the rest of the square
 * is left as the ground is. The game turns the storehouse's door to the sea
 * and runs a plank jetty from the yard out over the real water, bent round a
 * berth for the boat (src/render/pier.ts), made of the pieces at the foot of
 * this file; those are as they were.
 *
 * From the pack: walls, posts, the tiled roofs (`roofKit.ts`, `blue`), the
 * crane's beams and ropes, the lantern, stone faces and all the cargo. Made
 * by our code: the stone under the storehouse and the lantern (they go on
 * down where the ground falls away), the crane's winding drum and the
 * jetty, where the pack has nothing of the kind.
 */
import {bare, block, house, piece} from '../../recipes/kit.ts';
import {stick} from '../../recipes/kitTrade.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {
  BuildingRecipe,
  Part,
  Surface,
  Vec3,
  WorkPlace,
} from '../../recipes/types.ts';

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

/** The storehouse: its middle, size and wall height. */
const STORE = {x: -1.9, z: -0.45, width: 7.5, depth: 3.8, wall: 3};
const FRONT = STORE.z + STORE.depth / 2;
const BAY = STORE.width / 3;
const RUN = STORE.depth / 2 + 0.35;
const RISE = 2.1;
const EAVE = eaveY(PLINTH + STORE.wall, STORE.depth / 2, RUN, RISE);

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
    height: STORE.wall,
    front: ['plain', 'door', 'plain'],
    back: ['plain', 'slats', 'plain'],
    left: ['plain', 'slats'],
    right: ['slats', 'plain'],
    rise: 1,
  }).filter(part => !('roof' in part)),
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
  // The great roof, and the gable over the loading door, its far end in the
  // slope behind.
  ...tileGable({
    at: [STORE.x, EAVE, STORE.z],
    length: STORE.width + 0.9,
    run: RUN,
    rise: RISE,
    overhang: 0.9,
    colour: 'blue',
  }),
  ...tileGable({
    at: [STORE.x, EAVE - 0.1, FRONT - 0.65],
    turn: 90,
    length: 3.1,
    run: 1.45,
    rise: 1.35,
    overhang: 0.6,
    ends: [true, false],
    colour: 'blue',
  }),
  // A lamp either side of the door.
  piece('SM_Prop_Lantern_Wall_01', [STORE.x - 1.5, PLINTH + 2.6, FRONT + 0.3]),
  piece('SM_Prop_Lantern_Wall_01', [STORE.x + 1.5, PLINTH + 2.6, FRONT + 0.3]),
];

/** The derrick: a mast, braced at its foot, and a boom from low on it out
 * toward the jetty, a crate hanging from its tip on the hoisting rope, which
 * runs back to a winding drum. */
const MAST: Vec3 = [3.25, 0, 1.15];
const MAST_TOP = 6.3;
const BOOM_FOOT: Vec3 = [MAST[0], 1.4, MAST[2] + 0.15];
const BOOM_TIP: Vec3 = [1.9, 4.85, 4.75];
const LOAD = 2.0;

function crane(): Part[] {
  const [x, , z] = MAST;
  const top: Vec3 = [x, MAST_TOP - 0.1, z];
  const brace = (dx: number, dz: number): Part =>
    stick('beam', [x + dx, 0, z + dz], [x, 1.8, z], 0.65);
  return [
    // A sill of two timbers crossed on the ground, the mast and its braces.
    stick('beam', [x - 1.1, 0.1, z], [x + 1.1, 0.1, z], 0.6),
    stick('beam', [x, 0.1, z - 1.1], [x, 0.1, z + 1.1], 0.6),
    stick('beam', [x, 0, z], [x, MAST_TOP, z], 1.1),
    brace(-1, 0),
    brace(1, 0),
    brace(0, -1),
    brace(0, 1),
    block('box', 'charred', [x, MAST_TOP - 0.1, z], [1.1, 0.22, 0.5]),
    // The boom, and the stay that holds its tip up.
    stick('beam', BOOM_FOOT, BOOM_TIP, 0.75),
    stick('rope', top, BOOM_TIP, 1.6),
    // Back stays to stakes in the ground behind.
    stick('rope', top, [x + 1.2, 0, z - 1.7], 1.6),
    stick('rope', top, [x - 0.7, 0, z - 1.9], 1.6),
    block('box', 'wood', [x + 1.2, 0, z - 1.7], [0.12, 0.35, 0.12]),
    block('box', 'wood', [x - 0.7, 0, z - 1.9], [0.12, 0.35, 0.12]),
    // The hoisting rope down to the crate, and back to the drum.
    stick('rope', [BOOM_TIP[0], LOAD + 0.9, BOOM_TIP[2]], BOOM_TIP, 1.8),
    stick('rope', BOOM_TIP, [x + 0.65, 0.75, z + 0.55], 1.6),
    ...bare([
      piece('SM_Gen_Prop_Crate_02', [BOOM_TIP[0], LOAD, BOOM_TIP[2]], 25, 0.7),
    ]),
    stick(
      'rope',
      [BOOM_TIP[0] - 0.28, LOAD + 0.62, BOOM_TIP[2] - 0.05],
      [BOOM_TIP[0], LOAD + 0.9, BOOM_TIP[2]],
      1.4,
    ),
    stick(
      'rope',
      [BOOM_TIP[0] + 0.28, LOAD + 0.62, BOOM_TIP[2] + 0.05],
      [BOOM_TIP[0], LOAD + 0.9, BOOM_TIP[2]],
      1.4,
    ),
    // The winding drum on its trestles, with its spokes.
    ...[-0.35, 0.35].map(dx =>
      block('box', 'wood', [x + 0.65 + dx, 0, z + 0.55], [0.1, 0.75, 0.5]),
    ),
    {
      ...block(
        'drum',
        'cutwood',
        [x + 0.25, 0.75, z + 0.55],
        [0.36, 0.8, 0.36],
      ),
      tilt: [0, -90],
    },
    {
      ...block('drum', 'straw', [x + 0.45, 0.75, z + 0.55], [0.4, 0.4, 0.4]),
      tilt: [0, -90],
    },
    block('box', 'wood', [x + 1.1, 0.42, z + 0.55], [0.06, 0.66, 0.06]),
  ];
}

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

/** The bales and the sake that the master checks against the tally. */
const BALES: Vec3 = [-4.75, YARD, 2.55];
const SAKE: Vec3 = [-2.95, YARD, 2.45];

/** Rice, sake and boxed goods waiting for a boat. */
const cargo: Part[] = [
  // Rice bales by the west end of the storehouse, and the sake beside them.
  piece('SM_Prop_StrawBag_Pile_01', BALES, 8, 0.9),
  piece('SM_Prop_Sake_Barrel_Stack_01', SAKE, -6),
  piece('SM_Gen_Prop_Rope_02', [-3.55, YARD, 3.35], 0, 0.5),
  // Under the crane, the goods it lifts.
  piece('SM_Gen_Prop_Crate_02', [1.6, YARD, 2.75], 84, 0.8),
  piece('SM_Gen_Prop_Crate_02', [1.6, YARD + 0.7, 2.75], 70, 0.7),
  piece('SM_Prop_Barrel_01', [2.3, YARD, 2.7], 40),
  // East of the storehouse, stacked goods.
  piece('SM_Gen_Prop_Crate_02', [3.1, YARD, -1.35], 6),
  piece('SM_Gen_Prop_Crate_02', [4.25, YARD, -1.4], -4),
  piece('SM_Gen_Prop_Crate_02', [3.65, YARD + 0.88, -1.37], 14),
  piece('SM_Prop_Barrel_02', [5.0, YARD, -0.3], 40),
];

const banner: Part = {flag: true, at: [-5.35, YARD, 3.55], height: 3.6};

/** The middle of what the master counts, and where it is counted from: off
 * to one side, so that the pointing and the tally are seen side on, whichever
 * way the storehouse is turned. */
const COUNTED = {x: (BALES[0] + SAKE[0]) / 2, z: (BALES[2] + SAKE[2]) / 2};
const TALLY = {x: -2.6, z: 3.85};

/**
 * The master's round: before the bales and the sake by the storehouse,
 * counting them against the tally, and hailing a boat (the second of its
 * motions). Where the game has laid a pier, the hailing is done from out on
 * its planks (src/render/pierWalk.ts); the place here is for a harbour whose
 * sea has gone, at the seaward edge of the yard.
 */
export const HARBOUR_ROUND: readonly WorkPlace[] = [
  {
    ...TALLY,
    face:
      (Math.atan2(COUNTED.x - TALLY.x, COUNTED.z - TALLY.z) * 180) / Math.PI +
      360,
    up: YARD,
    work: 0,
    seconds: 21,
  },
  {x: 0, z: 4.8, face: 0, up: YARD, work: 1, seconds: 19},
];

/** The yard before the storehouse, in metres: how far south its front wall
 * stands, and what is counted there. */
export const HARBOUR_YARD = {front: FRONT, cargo: [BALES, SAKE]} as const;

const harbour: BuildingRecipe = {
  key: 'harbour',
  name: 'Harbour',
  size: 3,
  tell: 'a blue-roofed storehouse, a timber crane and a stone night lantern',
  noFooting: true,
  post: HARBOUR_ROUND,
  parts: [
    ...store,
    ...crane(),
    ...nightLantern(4.75, 2.95),
    ...bare(cargo),
    banner,
  ],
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
