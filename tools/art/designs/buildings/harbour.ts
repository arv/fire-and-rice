/**
 * The harbour. A long tile-roofed storehouse stands on a stone quay that
 * fills the north half of the square. South of it are stone steps down into
 * the water, a rock breakwater and a plank jetty bent round an empty berth,
 * left free for the game's boats. A tall stone night lantern (joyato) on its
 * own stone base marks the quay's east end.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Surface} from '../../recipes/types.ts';

/** How high the quay and the jetty deck stand over the ground. */
const DECK = 0.6;
/** The top of the quay's front wall; the water starts here. */
const EDGE = 0.2;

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
const BACK = -5.55;
/** How far the foot of the quay's walls stands out. */
const FOOT = 0.38;

/** The quay: a stone-faced bank with a trodden top and a stone rim. */
function quay(): Part[] {
  const middle = (EDGE + BACK) / 2;
  const deep = EDGE - BACK;
  const wall = DECK - 0.04;
  const rim = (x: number, z: number, width: number, depth: number): Part =>
    block('box', 'stone', [x, DECK - 0.1, z], [width, 0.14, depth]);
  const parts: Part[] = [
    block('box', 'earth', [0, 0, middle], [SIDE * 2, DECK, deep]),
    rim(0, EDGE - 0.15, SIDE * 2 + 0.04, 0.3),
    rim(0, BACK + 0.12, SIDE * 2 + 0.04, 0.24),
    rim(-SIDE + 0.12, middle, 0.24, deep),
    rim(SIDE - 0.12, middle, 0.24, deep),
    // Stone on every side, since the game may turn the harbour any way.
    // The front one stops at the steps, at its east end.
    ...stoneWall([-SIDE, EDGE], 0, SIDE + 2.7),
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
  // Broad steps down into the water, for loading at any tide.
  parts.push(
    piece(
      'SM_Env_Stone_Stairs_03',
      [2.7, 0, EDGE + 1.28],
      0,
      [1.24, 0.43, 0.46],
    ),
  );
  return parts;
}

const water: Part[] = [
  block('box', 'water', [0, 0, (EDGE + 5.95) / 2], [11.9, 0.05, 5.95 - EDGE]),
];

/** Boards laid across the walking line, in two shades. */
function planks(
  from: number,
  to: number,
  across: number,
  middle: number,
  along: 'x' | 'z',
): Part[] {
  const count = Math.round((to - from) / 0.36);
  const step = (to - from) / count;
  return Array.from({length: count}, (_, i): Part => {
    const run = from + step * (i + 0.5);
    const surface: Surface = i % 3 === 1 ? 'earth' : 'wood';
    // Ends that do not quite line up.
    const wide = across + ((i * 5) % 3) * 0.05;
    return along === 'z'
      ? block(
          'box',
          surface,
          [middle, DECK - 0.1, run],
          [wide, 0.1, step - 0.04],
        )
      : block(
          'box',
          surface,
          [run, DECK - 0.1, middle],
          [step - 0.04, 0.1, wide],
        );
  });
}

/** A pile that stands up past the deck to tie boats to. */
function pile(x: number, z: number): Part[] {
  return [
    block('drum', 'wood', [x, 0, z], [0.26, DECK + 0.42, 0.26]),
    block('drum', 'straw', [x, DECK + 0.17, z], [0.3, 0.1, 0.3]),
    block('drum', 'cutwood', [x, DECK + 0.42, z], [0.22, 0.04, 0.22]),
  ];
}

const jetty: Part[] = [
  // Out from the quay, then east along the far side of the berth.
  ...planks(EDGE, 5.6, 1.8, -2.5, 'z'),
  ...planks(-1.6, 2.4, 1.5, 4.75, 'x'),
  // Beams under the boards, so that no plank hangs in the air.
  ...[-3.2, -1.8].map(x =>
    block(
      'box',
      'charred',
      [x, DECK - 0.24, (EDGE + 5.55) / 2],
      [0.16, 0.14, 5.55 - EDGE],
    ),
  ),
  ...[4.2, 5.3].map(z =>
    block('box', 'charred', [0.4, DECK - 0.24, z], [4, 0.14, 0.16]),
  ),
  ...[1.5, 2.8, 4, 5.6].flatMap(z => pile(-3.45, z)),
  ...[1.5, 2.8].flatMap(z => pile(-1.55, z)),
  ...[-1.5, 0.45, 2.4].flatMap(x => pile(x, 5.52)),
  ...[0.45, 2.4].flatMap(x => pile(x, 3.98)),
];

const breakwater: Part[] = [
  piece('SM_Env_Wall_Rock_01', [-5.4, 0, 3.25], -90, [1, 0.62, 1]),
  piece('SM_Env_Wall_Rock_01', [-5.35, 0, 5.75], -90, [0.95, 0.5, 1]),
];

/** The storehouse: white plaster over dark boards, as on a kura. */
const STORE = {x: -1.7, z: -3.65, width: 7, depth: 3.5};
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
  piece('SM_Prop_StrawBag_Pile_01', [-4.55, DECK, -0.85], 8, 0.9),
  piece('SM_Prop_Sake_Barrel_Stack_01', [0.55, DECK, -1.05], -6),
  // East of the storehouse, stacked goods.
  piece('SM_Gen_Prop_Crate_02', [3.1, DECK, -4.7], 6),
  piece('SM_Gen_Prop_Crate_02', [4.25, DECK, -4.75], -4),
  piece('SM_Gen_Prop_Crate_02', [3.65, DECK + 0.88, -4.72], 14),
  piece('SM_Gen_Prop_Crate_02', [4.35, DECK, -3.25], 82, 0.85),
  piece('SM_Prop_Barrel_01', [5.12, DECK, -1.9], 40),
  // Out on the jetty.
  piece('SM_Gen_Prop_Crate_02', [-2.95, DECK, 4.75], 24, 0.75),
  piece('SM_Gen_Prop_Rope_02', [1.35, DECK, 4.75], 0, 0.5),
];

const banner: Part = {flag: true, at: [2.15, DECK, -0.3], height: 3.6};

const harbour: BuildingRecipe = {
  key: 'harbour',
  name: 'Harbour',
  size: 3,
  tell: 'bent jetty off a stone quay, with a tall stone night lantern',
  parts: [
    ...water,
    ...quay(),
    ...jetty,
    ...breakwater,
    ...store,
    ...nightLantern(3.9, -0.95),
    ...cargo,
    banner,
  ],
};

export default harbour;
