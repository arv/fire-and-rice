/**
 * The stable: a long, low row of three stalls along the north side under the
 * pack's tiles, open all along its front: that open front, with a horse's
 * gear in every stall, is the feature. Each stall has straw bedding, a hay
 * rack on the back wall, a bucket, and rails between it and the next, with
 * a saddle thrown over each rail and a lead rope hung on each front post. A
 * small gable over the middle stall breaks the long roof. South of it a
 * paddock of trodden ground inside a post-and-rail fence, with straw kicked
 * about, a water trough and bales of hay. Two tiles square; the way in is
 * the gap in the south fence.
 *
 * The pack's own: the walls, posts, rails, tiles, fence timbers, hay bales,
 * trough and its water, buckets, ropes, and the straw-covered ground. Still
 * ours: the saddles (the pack has none; the horse's own is drawn by
 * lib/tack.ts) and the loose hay in the racks. No horse stands here: a
 * building recipe can place only pack pieces, code blocks and roofs, and the
 * horse is a separate rigged model.
 */
import {before, REACH} from '../../../../src/render/art/workClipsTrade.ts';
import {bare, block, house, piece, post} from '../../recipes/kit.ts';
import {rail} from '../../recipes/kitMilitary.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {
  BlockPart,
  BuildingRecipe,
  Part,
  Surface,
} from '../../recipes/types.ts';

/**
 * The stall row: its middle, half its width and depth, its walls' height.
 * The walls are tall enough that from the game camera the stalls show
 * under the eaves.
 */
const ROW_Z = -2.75;
const HALF_X = 3.6;
const HALF_Z = 1.1;
const HIGH = 2.9;
/** The roof: eave to ridge, level and up. Low, so the row stays long. */
const RUN = HALF_Z + 0.35;
const RISE = 1.1;
const EAVE = eaveY(HIGH, HALF_Z, RUN, RISE);
/** Where the stall fronts stand, and the back wall's inside face. */
const FRONT = ROW_Z + HALF_Z;
const BACK = ROW_Z - HALF_Z + 0.15;
/** The paddock's sides and south fence, and half the gap in it. */
const SIDE = 3.7;
const SOUTH = 3.7;
const GATE = 1;

/** The middle of each stall, west to east, and the rails between them. */
const STALLS = [-2.4, 0, 2.4] as const;
const DIVIDERS = [-1.2, 1.2] as const;
/** The top rail between two stalls, where a saddle hangs. */
const RAIL = 1.3;

/** A storey's walls without the code roof the kit would add. */
function walls(spec: Omit<Parameters<typeof house>[0], 'rise'>): Part[] {
  return house({...spec, rise: 1}).filter(part => !('roof' in part));
}

/**
 * A post-and-rail fence of the pack's timbers from one point to another:
 * a post every `spans`th of the way and two rails along it.
 */
function railFence(
  from: readonly [number, number],
  to: readonly [number, number],
  spans: number,
): Part[] {
  const parts: Part[] = [];
  for (let i = 0; i <= spans; i++) {
    const t = i / spans;
    const x = from[0] + (to[0] - from[0]) * t;
    const z = from[1] + (to[1] - from[1]) * t;
    parts.push(rail([x, 0, z], [x, 1.35, z], 0.2));
  }
  for (const y of [0.6, 1.15]) {
    parts.push(rail([from[0], y, from[1]], [to[0], y, to[1]], 0.12));
  }
  return parts;
}

/**
 * Straw: the pack's ragged patch of ground covered in straw, at a size and
 * a turn.
 */
function straw(x: number, z: number, size: number, turn: number): Part {
  return {
    ...piece('SM_Gen_Env_Ground_Dirt_01', [x, 0, z], turn, [size, 1.5, size]),
    surface: 'straw',
  };
}

/**
 * A high-bowed saddle over its red cloth, thrown across a rail running
 * north to south at height `y`.
 */
function saddle(x: number, y: number, z: number): Part[] {
  const at = (
    surface: Surface,
    dx: number,
    dy: number,
    dz: number,
    size: readonly [number, number, number],
    shape: BlockPart['block'] = 'box',
  ) => block(shape, surface, [x + dx, y + dy, z + dz], size);
  return [
    // The cloth lies over the rail and hangs down both sides.
    at('vermilion', 0, 0.04, 0, [0.62, 0.06, 0.9]),
    at('vermilion', 0.29, -0.34, 0, [0.05, 0.38, 0.9]),
    at('vermilion', -0.29, -0.34, 0, [0.05, 0.38, 0.9]),
    // The seat between its two rounded bows, and a stirrup hung each side.
    at('wood', 0, 0.1, 0, [0.34, 0.11, 0.5]),
    at('charred', 0, 0.08, -0.27, [0.52, 0.36, 0.12], 'dome'),
    at('charred', 0, 0.08, 0.27, [0.52, 0.31, 0.12], 'dome'),
    at('charred', 0.35, -0.5, 0.05, [0.24, 0.1, 0.12]),
    at('charred', -0.35, -0.5, 0.05, [0.24, 0.1, 0.12]),
  ];
}

/**
 * A hay rack on the back wall: a rail out from the wall over slanted bars,
 * with loose hay heaped in it.
 */
function hayRack(x: number): Part[] {
  const out = BACK + 0.45;
  return [
    rail([x - 0.75, 1.55, out], [x + 0.75, 1.55, out], 0.1),
    ...[-0.6, 0, 0.6].map(dx =>
      rail([x + dx, 1.05, BACK], [x + dx, 1.55, out], 0.07),
    ),
    block('dome', 'straw', [x, 1.15, BACK + 0.22], [1.45, 0.5, 0.42]),
  ];
}

/** The stall row: walls on three sides, open to the paddock. */
const row: Part[] = [
  ...walls({
    at: [0, 0, ROW_Z],
    size: [HALF_X * 2, HALF_Z * 2],
    height: HIGH,
    front: [],
    back: ['lattice', 'lattice', 'lattice'],
    left: ['lattice'],
    right: ['lattice'],
  }),
  ...tileGable({
    at: [0, EAVE, ROW_Z],
    length: HALF_X * 2 + 0.6,
    run: RUN,
    rise: RISE,
    overhang: 0.45,
    colour: 'red',
  }),
  // The small gable over the middle stall, its far end buried at the main
  // ridge, its ridge kept under the main one.
  ...tileGable({
    at: [0, EAVE + 0.05, ROW_Z + 1.05],
    turn: 90,
    length: 2.1,
    run: 1.2,
    rise: 0.95,
    overhang: 0.4,
    ends: [true, false],
    colour: 'red',
  }),
  // Posts at the front between the stalls, and two rails from each back to
  // the wall, a saddle thrown over the top one and a lead rope on the post.
  ...DIVIDERS.flatMap(x => [
    post(x, FRONT, HIGH + 0.1, 0, 0.4),
    rail([x, RAIL, FRONT], [x, RAIL, BACK], 0.12),
    rail([x, 0.65, FRONT], [x, 0.65, BACK], 0.12),
    ...bare([
      ...saddle(x, RAIL + 0.06, ROW_Z + 0.25),
      {
        piece: 'SM_Gen_Prop_Rope_03',
        at: [x, 1.75, FRONT + 0.24] as const,
        tilt: [90, 0] as const,
        scale: 0.45,
      },
    ]),
  ]),
  ...STALLS.flatMap((x, i) =>
    bare([
      straw(x, ROW_Z + 0.2, 0.5, i * 125),
      ...hayRack(x),
      piece('SM_Prop_Bucket_02', [x + 0.65, 0, FRONT - 0.45], 30 * i),
    ]),
  ),
];

/** Straw kicked out of the stalls, which the groom rakes together: the
 * middle of each patch. */
export const KICKED_STRAW = [
  [1.4, -1.0],
  [-1.2, -0.9],
] as const;

/** The hay by the east fence, in bales one on the other: their middle, half
 * their width and length, and how high the top one reaches. */
export const HAY = {
  x: 3.05,
  z: 2.5,
  halfX: 0.463,
  halfZ: 0.776,
  top: 1.43 + 0.479,
};

/** The paddock: the ground's own trodden earth inside the fence. */
const paddock: Part[] = [
  ...railFence([-SIDE, FRONT + 0.1], [-SIDE, SOUTH], 2),
  ...railFence([SIDE, FRONT + 0.1], [SIDE, SOUTH], 2),
  ...railFence([-SIDE, SOUTH], [-GATE, SOUTH], 1),
  ...railFence([GATE, SOUTH], [SIDE, SOUTH], 1),
  ...bare([
    // Straw kicked out of the stalls and spilt round the hay.
    straw(KICKED_STRAW[1][0], KICKED_STRAW[1][1], 0.3, 40),
    straw(KICKED_STRAW[0][0], KICKED_STRAW[0][1], 0.25, 160),
    straw(2.6, 2.2, 0.32, 75),
    // The trough: the pack's wooden tub drawn out long and low, full.
    piece('SM_Prop_Bath_01', [-3.35, 0, 0.1], 0, [0.32, 0.6, 0.85]),
    piece('SM_Prop_Bath_01_Insert_01', [-3.35, 0, 0.1], 0, [0.32, 0.6, 0.85]),
    // Hay in bales by the east fence, one on the other.
    piece('SM_Prop_StrawBag_01', [HAY.x, 0.48, HAY.z], 0),
    piece('SM_Prop_StrawBag_01', [HAY.x - 0.05, 1.43, HAY.z - 0.05], -6),
  ]),
];

/** How far before the groom the middle of the straw it rakes is. */
const RAKED = (REACH.rake.near + REACH.rake.far) / 2;

/**
 * The groom's round, all of it in the open paddock: raking together the
 * straw before the stalls, to one side and then the other, and pulling hay
 * down from the bales.
 */
export const GROOMS_ROUND = [
  {...before(KICKED_STRAW[0], 90, RAKED), work: 0, seconds: 12},
  {...before(KICKED_STRAW[1], 270, RAKED), work: 0, seconds: 10},
  {
    ...before([HAY.x - HAY.halfX, HAY.z - 0.05], 90, REACH.hay.ahead),
    work: 1,
    seconds: 13,
  },
] as const;

const stable: BuildingRecipe = {
  key: 'stable',
  name: 'Stable',
  size: 2,
  tell: 'long tiled stall row, open to a fenced paddock, gear in every stall',
  post: GROOMS_ROUND,
  parts: [...row, ...paddock],
};

export default stable;
