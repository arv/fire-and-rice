/**
 * The tatara, the iron village's great furnace hall (takadono): the biggest
 * and tallest workshop of the domain. One broad roof of the pack's brown
 * tiles, ridge across the front, is lifted high on great posts over the clay
 * furnace, with a raised smoke roof running along its ridge and the glow
 * showing in the gap under it. The hall is walled in dark planks on three
 * sides, with smoke vents under the eaves, and stands wide open to the south,
 * so the game camera looks in under the high eave at the fire.
 *
 * The furnace lies east to west, its long side to the front, burning along
 * its whole top. A great treadle bellows stands at each end, blowing in
 * through bamboo pipes. Out in front lie what comes out of it, a heap of slag
 * and a raw bloom of iron with its tongs, and to the sides what goes in: iron
 * sand in a plank bin to the west, charcoal to the east.
 *
 * Still made by our code, because the pack has nothing for them: the fire and
 * its glow, the bellows' chests, the slag and the heaped sand.
 */
import {block, piece, post} from '../../recipes/kit.ts';
import {
  charcoal,
  charcoalBasket,
  flames,
  waterBucket,
} from '../../recipes/kitCrafts.ts';
import type {Flame} from '../../recipes/kitCrafts.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The hall: its posts east and west, north and south, and their height. */
const EAST = 3.2;
const NORTH = -3.1;
const SOUTH = 0.9;
const TOP = 5.0;
/** The roof: its ridge's line, each slope's reach and the ridge's rise. */
const RIDGE_Z = (NORTH + SOUTH) / 2;
const HALF = (SOUTH - NORTH) / 2;
const RUN = HALF + 0.4;
const RISE = 2.3;
const EAVE = eaveY(TOP, HALF, RUN, RISE);
const RIDGE = EAVE + RISE;
/** The smoke roof on the ridge: its length, and how high it is lifted. */
const LOUVRE = 4.4;
const LIFT = 1.1;

/** The furnace: its middle north to south, size and the top of its charge. */
const FURNACE_Z = 1.35;
const FURNACE_SCALE = 1.35;
const CHARGE = 1.05 * FURNACE_SCALE;
/** Each bellows' middle, east or west. */
const BELLOWS_X = 2.35;

/** The fire along the charge, east to west: one ragged blaze. */
const FIRE: readonly Flame[] = [
  ['vermilion', -1.05, -0.1, 0.48, 0.54, 7],
  ['straw', -0.92, 0.12, 0.33, 0.48, -8],
  ['vermilion', -0.7, 0.16, 0.44, 0.74, -11],
  ['vermilion', -0.55, -0.14, 0.5, 0.93, 8],
  ['straw', -0.42, 0.07, 0.37, 0.8, -4],
  ['vermilion', -0.15, 0.13, 0.55, 0.67, -10],
  ['straw', -0.05, -0.13, 0.35, 0.64, 10],
  ['vermilion', 0.25, -0.11, 0.53, 0.8, 11],
  ['vermilion', 0.42, 0.11, 0.5, 1.12, -5],
  ['straw', 0.58, -0.04, 0.4, 0.9, 4],
  ['vermilion', 0.75, -0.16, 0.42, 0.61, 12],
  ['straw', 0.85, 0.14, 0.31, 0.54, -11],
  ['vermilion', 1.05, 0.02, 0.5, 0.58, -4],
  ['straw', 1.12, -0.09, 0.26, 0.42, 6],
];

/** One wall of dark planks from post to post, in courses 1.5 m high, with
 * the smoke vents' latticed boards in the top course. */
function plankWall(
  from: readonly [number, number],
  to: readonly [number, number],
): Part[] {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const length = Math.hypot(dx, dz);
  const turn = (Math.atan2(-dz, dx) * 180) / Math.PI;
  const count = Math.max(1, Math.round(length / 2.5));
  const step = length / count;
  const courses = Math.ceil(TOP / 1.5);
  const high = TOP / courses;
  const parts: Part[] = [];
  for (let i = 0; i < count; i++) {
    const at = [from[0] + (dx * i) / count, from[1] + (dz * i) / count];
    for (let course = 0; course < courses; course++) {
      const vent = course === courses - 1;
      parts.push(
        piece(
          vent ? 'SM_Bld_Wall_Block_Window_01' : 'SM_Bld_Wall_Block_01',
          [at[0]!, course * high, at[1]!],
          turn,
          [step / 2.5, high / 1.5, 1],
        ),
      );
    }
  }
  return parts;
}

/** The great posts, the plank walls and the high roof. */
function hall(): Part[] {
  const parts: Part[] = [];
  for (const x of [-EAST, 0, EAST]) {
    for (const z of [NORTH, SOUTH]) {
      // No post stands in the open front's middle.
      if (x === 0 && z === SOUTH) continue;
      parts.push(post(x, z, TOP + 0.1, 0, 0.62));
    }
  }
  parts.push(
    ...plankWall([EAST, NORTH], [-EAST, NORTH]),
    ...plankWall([-EAST, NORTH], [-EAST, SOUTH]),
    ...plankWall([EAST, SOUTH], [EAST, NORTH]),
    // A beam across the open front under the eave, to carry the roof.
    {
      piece: 'SM_Gen_Bld_Beam_01',
      at: [-EAST - 0.2, TOP - 0.45, SOUTH],
      turn: 90,
      scale: [1.3, 1.3, ((EAST + 0.2) * 2) / 5],
    },
    ...tileGable({
      at: [0, EAVE, RIDGE_Z],
      length: EAST * 2 + 1.2,
      run: RUN,
      rise: RISE,
      overhang: 0.8,
      colour: 'red',
    }),
    ...smokeRoof(),
  );
  return parts;
}

/** The smoke's way out: a short roof lifted on posts over the ridge, the
 * glow of the fire showing in the gap under it. */
function smokeRoof(): Part[] {
  const base = RIDGE - 0.15;
  const parts: Part[] = [
    block('box', 'vermilion', [0, base, RIDGE_Z], [LOUVRE - 0.6, LIFT, 0.8]),
    ...tileGable({
      at: [0, base + LIFT, RIDGE_Z],
      length: LOUVRE,
      run: 1.0,
      rise: 0.85,
      overhang: 0.4,
      colour: 'red',
    }),
  ];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      parts.push(
        post(
          x * (LOUVRE / 2 - 0.35),
          RIDGE_Z + z * 0.45,
          LIFT + 0.1,
          base,
          0.22,
        ),
      );
    }
  }
  return parts;
}

/** The clay furnace lying east to west, burning along its whole top. */
function furnace(): Part[] {
  return [
    piece('SM_Prop_Furnace_01', [0, 0, FURNACE_Z], 90, FURNACE_SCALE),
    piece('SM_Prop_Furnace_01_Insert_01', [0, 0, FURNACE_Z], 90, FURNACE_SCALE),
    block('box', 'vermilion', [0, CHARGE - 0.08, FURNACE_Z], [2.4, 0.08, 0.7]),
    ...flames([0, CHARGE - 0.04, FURNACE_Z], FIRE),
  ];
}

/** A great treadle bellows at one end of the furnace: a long chest, the
 * board the crew rocks on it, and its blast pipes. */
function bellows(side: 1 | -1): Part[] {
  const x = side * BELLOWS_X;
  const parts: Part[] = [
    block('box', 'wood', [x, 0, FURNACE_Z], [0.95, 0.55, 2.2]),
    // The log the treadle board rocks on.
    {
      block: 'drum',
      surface: 'cutwood',
      at: [x - 0.5, 0.55, FURNACE_Z],
      tilt: [0, -90],
      size: [0.14, 1.0, 0.14],
    },
  ];
  // The treadle: the pack's planks laid side by side over the log, where
  // the crew stands and rocks.
  for (const across of [-0.29, 0, 0.29]) {
    parts.push(
      piece(
        'SM_Gen_Prop_Plank_01',
        [x + across, 0.68, FURNACE_Z],
        90,
        [1.3, 1, 1],
      ),
    );
  }
  for (const along of [-0.3, 0.3]) {
    // The pack's bamboo pole, from the chest in to the furnace's end.
    parts.push({
      piece: 'SM_Prop_Pole_01',
      at: [side * (BELLOWS_X - 0.48), 0.4, FURNACE_Z + along],
      tilt: [0, side * 90],
      scale: [1.4, 0.15, 1.4],
    });
  }
  return parts;
}

/** Black iron sand heaped in a bin of the pack's dark planks. */
function sandBin(x: number, z: number): Part[] {
  const board = (at: [number, number], turn: number, length: number): Part =>
    piece('SM_Bld_Wall_Block_01', [at[0], 0, at[1]], turn, [
      length / 2.5,
      0.22,
      0.5,
    ]);
  return [
    board([x - 0.55, z - 0.7], 0, 1.1),
    board([x - 0.55, z + 0.7], 0, 1.1),
    board([x - 0.55, z - 0.7], -90, 1.4),
    board([x + 0.55, z + 0.7], 90, 1.4),
    // The pack has no fine sand: heaps of our own.
    block('point', 'charred', [x, 0, z - 0.2], [0.95, 0.6, 0.8]),
    block('point', 'charred', [x + 0.05, 0, z + 0.35], [0.8, 0.36, 0.6]),
  ];
}

const tatara: BuildingRecipe = {
  key: 'tatara',
  name: 'Tatara furnace',
  size: 2,
  tell: 'great dark furnace hall under a high brown-tiled roof with a raised smoke roof, open to the south on its burning furnace',
  post: {x: 0, z: FURNACE_Z + 1.3, face: 180},
  smoke: [0, RIDGE - 0.15 + LIFT + 0.9, RIDGE_Z],
  parts: [
    ...hall(),
    ...furnace(),
    ...bellows(1),
    ...bellows(-1),

    // What comes out: slag raked from the furnace, and the raw bloom of iron
    // with the tongs that drew it.
    charcoal([-1.2, 0, 3.15], [0.9, 0.5, 0.7], 20),
    {
      ...piece('SM_Env_Rock_Small_10', [0.05, 0, 3.0], 30, [1.2, 1.9, 1.2]),
      tint: [1.6, 0.7, 0.45],
    },
    piece('SM_Prop_Tool_Tongs_01', [0.75, 0.02, 3.2], 70),

    // What goes in: iron sand to the west, charcoal to the east.
    ...sandBin(-2.6, 3.05),
    piece('SM_Prop_StrawBag_Pile_01', [3.15, 0.06, 3.0], 90, 0.75),
    ...charcoalBasket(2.2, 3.5, 1.0),
    ...waterBucket(-1.6, 3.75, 20),
  ],
};

export default tatara;
