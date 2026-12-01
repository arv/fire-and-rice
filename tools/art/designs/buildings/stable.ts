/**
 * The stable: a shallow shingle-roofed row of three open stalls along the
 * north side, each barred across the front over straw bedding, and a railed
 * paddock of trodden earth to the south with what a horse needs: a water
 * trough, hay, and a saddle on its stand. Two tiles square; the way in is the
 * gap in the south rail.
 *
 * No horse stands here: a building recipe can only place pack pieces, and the
 * pack has none.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
import type {
  BlockPart,
  BuildingRecipe,
  Part,
  Surface,
} from '../../recipes/types.ts';

/** Where the stall fronts stand, north of the footprint's middle. */
const FRONT = -1.3;
/** Half the paddock's width, and its south rail. */
const SIDE = 3.7;
const SOUTH = 3.75;

/** Two rails between posts, along a line running east-west or north-south. */
function rails(
  from: readonly [number, number],
  to: readonly [number, number],
  spans: number,
): Part[] {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const parts: Part[] = [];
  for (let i = 0; i <= spans; i++) {
    const t = i / spans;
    parts.push(post(from[0] + dx * t, from[1] + dz * t, 1.25, 0, 0.3));
  }
  const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2] as const;
  for (const y of [0.5, 0.98]) {
    parts.push(
      block(
        'box',
        'wood',
        [middle[0], y, middle[1]],
        [Math.max(Math.abs(dx), 0.11), 0.12, Math.max(Math.abs(dz), 0.11)],
      ),
    );
  }
  return parts;
}

/** A plank trough with water standing just below its rim, lying north-south. */
function trough(x: number, z: number): Part[] {
  const side = (dx: number) =>
    block('box', 'wood', [x + dx, 0, z], [0.12, 0.56, 2.1]);
  const end = (dz: number) =>
    block('box', 'wood', [x, 0, z + dz], [0.84, 0.56, 0.12]);
  return [
    side(-0.36),
    side(0.36),
    end(-0.99),
    end(0.99),
    block('box', 'water', [x, 0, z], [0.62, 0.47, 1.9]),
  ];
}

/**
 * Straw bedding: the pack's ragged patch of ground covered in straw, turned
 * differently in each stall, with a few loose stalks kicked out in front.
 */
function bedding(x: number, stall: number): Part[] {
  const stalk = (dx: number, z: number, turn: number) =>
    block('box', 'straw', [x + dx, 0.05, z], [0.46, 0.04, 0.05], turn);
  return [
    {
      ...piece(
        'SM_Gen_Env_Ground_Dirt_01',
        [x, 0, -2.1],
        stall * 125,
        [0.46, 1.5, 0.46],
      ),
      surface: 'straw',
    },
    block(
      'dome',
      'straw',
      [x + (stall - 1) * 0.3, 0.08, -2.8],
      [1.2, 0.3, 0.9],
    ),
    stalk(-0.65, -1.05, 20 + stall * 40),
    stalk(0.2, -0.95, -35 + stall * 25),
    stalk(0.7, -1.1, 70 - stall * 30),
    stalk(-0.1, -1.25, 105 + stall * 15),
  ];
}

/** Loose hay heaped round a pole. */
function haystack(x: number, z: number): Part[] {
  return [
    block('drum', 'straw', [x, 0, z], [1.25, 0.7, 1.25]),
    block('point', 'straw', [x, 0.62, z], [1.55, 1.15, 1.55]),
    block('drum', 'wood', [x, 1.55, z], [0.11, 0.6, 0.11]),
  ];
}

/** A high-bowed saddle over its red cloth, on a wooden stand. */
function saddleStand(x: number, z: number): Part[] {
  const at = (
    surface: Surface,
    dx: number,
    y: number,
    dz: number,
    size: readonly [number, number, number],
    shape: BlockPart['block'] = 'box',
  ) => block(shape, surface, [x + dx, y, z + dz], size);
  return [
    ...[-0.52, 0.52].flatMap(dx => [
      at('wood', dx, 0, -0.2, [0.11, 0.82, 0.11]),
      at('wood', dx, 0, 0.2, [0.11, 0.82, 0.11]),
      at('wood', dx, 0.42, 0, [0.08, 0.08, 0.4]),
    ]),
    at('wood', 0, 0.76, 0, [1.25, 0.14, 0.24]),
    // The cloth lies over the beam and hangs down both sides.
    at('vermilion', 0, 0.9, 0, [0.9, 0.06, 0.62]),
    at('vermilion', 0, 0.56, 0.29, [0.9, 0.38, 0.05]),
    at('vermilion', 0, 0.56, -0.29, [0.9, 0.38, 0.05]),
    // The seat between its two rounded bows, and a stirrup hung each side.
    at('wood', 0, 0.96, 0, [0.5, 0.11, 0.34]),
    at('charred', -0.27, 0.94, 0, [0.12, 0.36, 0.52], 'dome'),
    at('charred', 0.27, 0.94, 0, [0.12, 0.31, 0.52], 'dome'),
    at('wood', 0.05, 0.4, 0.33, [0.04, 0.56, 0.03]),
    at('charred', 0.05, 0.34, 0.35, [0.12, 0.1, 0.24]),
    at('wood', 0.05, 0.4, -0.33, [0.04, 0.56, 0.03]),
    at('charred', 0.05, 0.34, -0.35, [0.12, 0.1, 0.24]),
  ];
}

/** The middle of each stall, east to west. */
const STALLS = [-2.3, 0, 2.3] as const;

const stable: BuildingRecipe = {
  key: 'stable',
  name: 'Stable',
  size: 2,
  tell: 'barred stalls and a paddock with trough, hay and saddle',
  post: {x: 1.6, z: 0.9, face: 90},
  parts: [
    // The stall row, shallow so the game camera still sees into it.
    ...house({
      at: [0, 0, -2.5],
      size: [6.9, 2.4],
      height: 2.6,
      front: [],
      back: ['lattice', 'lattice', 'lattice'],
      left: ['plain'],
      right: ['plain'],
      roof: 'shingle',
      rise: 1.35,
      eaves: [0.4, 0.3],
    }),
    // A dark floor, with straw bedding heaped in each stall and spilling out.
    block('box', 'mud', [0, 0, -2.5], [6.8, 0.05, 2.4]),
    ...STALLS.flatMap((x, i) => bedding(x, i)),
    post(-1.15, FRONT, 2.7, 0, 0.55),
    post(1.15, FRONT, 2.7, 0, 0.55),
    block('box', 'wood', [-1.15, 0, -2.5], [0.14, 1.45, 2.4]),
    block('box', 'wood', [1.15, 0, -2.5], [0.14, 1.45, 2.4]),
    // The bar that holds a horse in, and its feed bucket outside.
    ...STALLS.map(x =>
      block('box', 'cutwood', [x, 1, FRONT], [2.3, 0.17, 0.14]),
    ),
    ...STALLS.map(x => piece('SM_Prop_Bucket_01', [x - 0.5, 0.02, -0.75], 20)),

    // The paddock: trodden earth inside two rails.
    piece('SM_Gen_Env_Ground_Dirt_01', [0, -0.04, 1.35], 0, [1.5, 1, 1.02]),
    ...rails([-SIDE, FRONT], [-SIDE, SOUTH], 3),
    ...rails([SIDE, FRONT], [SIDE, SOUTH], 3),
    ...rails([-SIDE, SOUTH], [-1, SOUTH], 2),
    ...rails([1, SOUTH], [SIDE, SOUTH], 2),
    ...trough(-2.65, 1.2),
    ...saddleStand(2.4, 0.6),
    ...haystack(2.65, 2.65),
  ],
};

export default stable;
