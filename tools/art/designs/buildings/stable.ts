/**
 * The stable: a long, low row of three stalls along the north side under a
 * deep roof of the pack's red tiles, open all along its front so the horses
 * show, with rails between the stalls and straw bedding in each. South of it
 * a paddock of trodden earth inside the pack's post-and-rail fence, with what
 * a horse needs: a water trough, bales of hay, and a saddle on its stand.
 * Two tiles square; the way in is the gap in the south fence.
 *
 * The pack's own: the walls, posts, stall rails, tiles, fence, hay bales,
 * trough and its water, bucket and the straw-covered ground. Still ours: the saddle and its
 * stand: the pack has no saddle (the horse's own is drawn by lib/tack.ts).
 * No horse stands here: a building recipe can only place
 * pack pieces, and the pack has none.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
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
/** Where the stall fronts stand, and the paddock's sides and south fence. */
const FRONT = ROW_Z + HALF_Z;
const SIDE = 3.7;
const SOUTH = 3.7;
/** Half the gap in the south fence. */
const GATE = 1;

/** The middle of each stall, west to east, and the rails between them. */
const STALLS = [-2.4, 0, 2.4] as const;
const DIVIDERS = [-1.2, 1.2] as const;

/** A storey's walls without the code roof the kit would add. */
function walls(spec: Omit<Parameters<typeof house>[0], 'rise'>): Part[] {
  return house({...spec, rise: 1}).filter(part => !('roof' in part));
}

/** The pack's post-and-rail fence, 2.5 m between posts as it comes, with
 * its pivot at its first post. `turn` 0 runs it east, -90 south. */
function fence(x: number, z: number, length: number, turn: number): Part {
  return piece('SM_Bld_Fence_01', [x, 0, z], turn, [length / 2.5, 1, 1]);
}

/**
 * Straw bedding: the pack's ragged patch of ground covered in straw, turned
 * differently in each stall.
 */
function bedding(x: number, stall: number): Part {
  return {
    ...piece(
      'SM_Gen_Env_Ground_Dirt_01',
      [x, 0, ROW_Z + 0.2],
      stall * 125,
      [0.5, 1.5, 0.5],
    ),
    surface: 'straw',
  };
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
    at: [0, eaveY(HIGH, HALF_Z, RUN, RISE), ROW_Z],
    length: HALF_X * 2 + 0.6,
    run: RUN,
    rise: RISE,
    overhang: 0.45,
    colour: 'red',
  }),
  // Posts at the front between the stalls, and a rail from each back to the
  // wall.
  ...DIVIDERS.flatMap(x => [
    post(x, FRONT, HIGH + 0.1, 0, 0.4),
    piece('SM_Bld_Railing_03', [x, 0, FRONT], 90, [(HALF_Z * 2) / 2.5, 1.2, 1]),
  ]),
  ...STALLS.map((x, i) => bedding(x, i)),
];

/** The paddock: trodden earth inside the fence, with the horses' needs. */
const paddock: Part[] = [
  piece('SM_Gen_Env_Ground_Dirt_01', [0, -0.04, 1.3], 0, [1.5, 1, 1.02]),
  fence(-SIDE, FRONT, (SOUTH - FRONT) / 2, -90),
  fence(-SIDE, (FRONT + SOUTH) / 2, (SOUTH - FRONT) / 2, -90),
  fence(SIDE, FRONT, (SOUTH - FRONT) / 2, -90),
  fence(SIDE, (FRONT + SOUTH) / 2, (SOUTH - FRONT) / 2, -90),
  fence(-SIDE, SOUTH, SIDE - GATE, 0),
  fence(GATE, SOUTH, SIDE - GATE, 0),
  piece('SM_Bld_Fence_End_01', [-GATE, 0, SOUTH]),
  piece('SM_Bld_Fence_End_01', [SIDE, 0, SOUTH]),
  // The trough: the pack's wooden tub drawn out long and low, full.
  piece('SM_Prop_Bath_01', [-3.35, 0, 0.1], 0, [0.32, 0.6, 0.85]),
  piece('SM_Prop_Bath_01_Insert_01', [-3.35, 0, 0.1], 0, [0.32, 0.6, 0.85]),
  // Hay in bales by the east fence, one on the other.
  piece('SM_Prop_StrawBag_01', [3.05, 0.48, 2.5], 0),
  piece('SM_Prop_StrawBag_01', [3.0, 1.43, 2.45], -6),
  ...saddleStand(2.4, 0.6),
];

const stable: BuildingRecipe = {
  key: 'stable',
  name: 'Stable',
  size: 2,
  tell: 'long low red-tiled stall row open to a fenced paddock',
  post: {x: 1.6, z: 0.9, face: 90},
  parts: [...row, ...paddock],
};

export default stable;
