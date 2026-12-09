/**
 * Charcoal kiln, tier I. The tell is the kiln itself: a lumpy mound of
 * banked earth, sooted black over its crown and round the stone arch at the
 * front where the fire burns, with a stout chimney at the back, turf and
 * stones round its foot, and planks and a ladder up its sides. The wood
 * waits in a thatched shed on the east and in bundles in front of it; the
 * charcoal stands in the yard in a stack, in heaped baskets and in bales.
 *
 * The mound, its arch and chimney are ours: the pack has no kiln. Round it
 * everything is the pack's: posts, wood bundles, baskets, bales, planks,
 * ladder, rake, tongs, bucket, turf and stones. The charcoal itself and the
 * thatch are ours too.
 */
import {FIRE_WORK, fromPlace, placeFor} from '../../recipes/fireWork.ts';
import {bare, block, piece, post} from '../../recipes/kit.ts';
import type {
  BuildingRecipe,
  Part,
  Surface,
  Vec3,
  WorkPlace,
} from '../../recipes/types.ts';

/** The middle of the mound: east to west, and north to south. */
const X = -0.45;
const Z = -0.45;

/** The arch of the firing mouth: its radius, and the height it springs from. */
const ARCH = 0.38;
const SPRING = 0.38;
/** The south face of the black opening. */
const MOUTH_Z = 0.98;

/**
 * Where the burner works: a rake's length out from the fire and to the east
 * of it, turned to the mouth, so that the mouth is never behind its back nor
 * hidden by it, and it has no call to step nearer. Its rake reaches the foot
 * of the fire from there, and the wood it throws in is stacked at its right
 * hand.
 */
const BURNER: WorkPlace = placeFor([X, MOUTH_Z + 0.1], 242, FIRE_WORK.kilnFoot);
const WOOD = fromPlace(BURNER, FIRE_WORK.kilnWood);
/** Where the rake leaves what it draws out. */
const RAKED = fromPlace(BURNER, [0, 0, 0.6]);

/** A round piece lying north to south; `at` is the middle of its north end. */
function lying(
  surface: Surface,
  at: Vec3,
  width: number,
  length: number,
  height = width,
): Part {
  return {
    block: 'drum',
    surface,
    at,
    tilt: [90, 0],
    size: [width, length, height],
  };
}

/** Round sticks stacked with their ends to the south. */
function stack(
  x: number,
  north: number,
  length: number,
  rows: number,
  base: number,
  thick: number,
  sides: readonly [Surface, Surface],
  end?: Surface,
): Part[] {
  const parts: Part[] = [];
  for (let row = 0; row < rows; row++) {
    const count = base - row;
    for (let i = 0; i < count; i++) {
      const east = x + (i - (count - 1) / 2) * thick;
      const up = thick / 2 + row * thick * 0.86;
      // Not all cut to one length.
      const long = length - ((i * 3 + row * 2) % 4) * 0.035;
      parts.push(lying(sides[(i + row) % 2]!, [east, up, north], thick, long));
      if (end) {
        parts.push(lying(end, [east, up, north + long], thick * 0.74, 0.02));
      }
    }
  }
  return parts;
}

/** Wedge stones set round the top of the mouth. */
function arch(): Part[] {
  const count = 7;
  return Array.from({length: count}, (_, i): Part => {
    const angle = ((i + 0.5) * Math.PI) / count;
    // The keystone stands proud, and its neighbours are uneven.
    const deep = i === 3 ? 0.3 : i % 2 ? 0.2 : 0.24;
    return {
      block: 'box',
      surface: 'stone',
      at: [X + Math.cos(angle) * ARCH, SPRING + Math.sin(angle) * ARCH, 0.88],
      tilt: [0, (angle * 180) / Math.PI - 90],
      size: [0.19, deep, 0.32],
    };
  });
}

/** The mouth: a clay face, a stone arch, dry-stone wings and the fire. */
function mouth(): Part[] {
  return [
    block('box', 'mud', [X, 0, 0.72], [1.1, 0.72, 0.4]),
    lying('mud', [X, SPRING + 0.03, 0.52], 1.1, 0.4, 0.96),
    block('box', 'charred', [X, 0, MOUTH_Z - 0.05], [ARCH * 2, SPRING, 0.1]),
    lying('charred', [X, SPRING, MOUTH_Z - 0.1], ARCH * 2, 0.1),
    ...arch(),
    ...[-1, 1].flatMap(side => [
      block(
        'box',
        'stone',
        [X + side * (ARCH + 0.12), 0, 0.88],
        [0.23, 0.19, 0.34],
        side * 5,
      ),
      block(
        'box',
        'stone',
        [X + side * (ARCH + 0.11), 0.19, 0.88],
        [0.21, 0.19, 0.31],
        side * -4,
      ),
    ]),
    // The pack's wall of rocks, with its pivot near its east end.
    {
      ...piece(
        'SM_Env_Wall_Rock_01',
        [X - 0.57, 0, 0.82],
        -14,
        [0.3, 0.4, 0.45],
      ),
      surface: 'stone',
    },
    {
      ...piece(
        'SM_Env_Wall_Rock_01',
        [X + 1.37, 0, 0.62],
        14,
        [0.3, 0.4, 0.45],
      ),
      surface: 'stone',
    },
    // Embers raked out in front.
    lying('charred', [X, 0, MOUTH_Z - 0.02], 0.74, 0.24, 0.1),
    block('dome', 'charred', [X - 0.12, 0.02, 1.13], [0.2, 0.09, 0.14]),
    block('dome', 'charred', [X + 0.16, 0.02, 1.09], [0.14, 0.07, 0.12]),
  ];
}

/**
 * The mound: domes of earth and mud and the pack's boulders, coloured as
 * earth, heaped unevenly; soot over the crown and round the mouth.
 */
function mound(): Part[] {
  const lump = (
    name: string,
    surface: Surface,
    at: Vec3,
    turn: number,
    scale: Vec3,
  ): Part => ({...piece(name, at, turn, scale), surface});
  return [
    block('dome', 'earth', [X, 0, Z], [2.8, 0.8, 2.75]),
    block('dome', 'mud', [X, 0, Z - 0.05], [2.25, 1.4, 2.25], 18),
    lump(
      'SM_Gen_Env_Rock_01',
      'earth',
      [X - 0.6, -0.05, Z - 0.35],
      30,
      [0.6, 0.95, 0.65],
    ),
    lump(
      'SM_Gen_Env_Rock_05',
      'mud',
      [X + 0.6, -0.12, Z - 0.45],
      -40,
      [0.38, 0.62, 0.55],
    ),
    lump(
      'SM_Gen_Env_Rock_06',
      'earth',
      [X + 0.05, -0.2, Z - 0.75],
      70,
      [0.42, 0.68, 0.42],
    ),
    // Soot over the crown, round the chimney's foot.
    block('dome', 'charred', [X, 0.92, Z - 0.3], [1.35, 0.6, 1.3], 10),
    // And round the mouth, where the smoke comes out at lighting.
    block('dome', 'charred', [X, 0, 0.42], [1.5, 1.0, 0.85]),
    // Turf and stones round the foot.
    ...(
      [
        ['SM_Env_Grass_Clump_01', -1.75, 0.2, 0, 0.7],
        ['SM_Env_Grass_Clump_02', -1.6, -1.35, 70, 0.8],
        ['SM_Env_Grass_Clump_01', 0.7, -1.75, 140, 0.6],
        ['SM_Env_Grass_Clump_02', 0.55, 0.55, 200, 0.6],
        ['SM_Env_Grass_Clump_01', -1.25, 0.9, 260, 0.55],
      ] as const
    ).map(([name, x, z, turn, size]) => piece(name, [x, 0, z], turn, size)),
    ...(
      [
        [-1.8, -0.4, 20, 0.9],
        [-1.45, -1.65, 110, 0.8],
        [0.85, 0.3, 60, 0.75],
      ] as const
    ).map(([x, z, turn, size]) => ({
      ...piece('SM_Env_Rock_Small_10', [x, 0, z], turn, size),
      surface: 'stone' as const,
    })),
    // Two planks up the west side, for the burner to reach the top.
    ...[-0.16, 0.16].map((south): Part => ({
      piece: 'SM_Gen_Prop_Plank_01',
      at: [X - 1.05, 0.62, Z + 0.15 + south],
      tilt: [0, 48],
      scale: [0.95, 1, 1],
    })),
  ];
}

/** The chimney rises from the back of the mound. */
function chimney(): Part[] {
  const z = -1.3;
  return [
    block('drum', 'clay', [X, 0.3, z], [0.66, 1.45, 0.66]),
    block('drum', 'mud', [X, 1.75, z], [0.72, 0.12, 0.72]),
    block('drum', 'clay', [X, 1.87, z], [0.5, 0.48, 0.5]),
    block('drum', 'stone', [X, 2.32, z], [0.66, 0.16, 0.66]),
    // Soot round the open top.
    block('drum', 'charred', [X, 2.47, z], [0.48, 0.03, 0.48]),
  ];
}

/** Split wood waiting under a low thatch roof on four pack posts. */
function woodShed(): Part[] {
  const x = 1.4;
  return [
    ...[-1.8, -0.4].flatMap(z =>
      [-0.55, 0.55].map(east => post(x + east, z, 1.45, 0, 0.28)),
    ),
    {roof: 'thatch', at: [x, 1.25, -1.1], turn: 90, size: [1.95, 1.35, 0.55]},
    // The pack's bundles of split wood, two on two.
    ...bare(
      [-0.22, 0.22].flatMap(east => [
        piece('SM_Prop_Wood_01', [x + east, 0, -1.45], 90, 1.05),
        piece('SM_Prop_Wood_01', [x + east, 0, -0.8], 90, 1.05),
      ]),
    ),
  ];
}

/** The burner's tools: a ladder up to the chimney, tongs, bucket. The rake is
 * in its hand. */
function tools(): Part[] {
  return [
    // Leaning east against the chimney from the west side of the mound.
    {
      piece: 'SM_Prop_Ladder_01',
      at: [X - 1.42, 0, -1.3],
      turn: 90,
      tilt: [26, 0],
      scale: [1, 0.82, 1],
    },
    piece('SM_Prop_Tool_Tongs_01', [X - 0.75, 0.02, 1.3], 70),
    piece('SM_Prop_Bucket_01', [1.72, 0, 1.6], 30, 0.75),
    // The wood to feed the fire, carried out and stacked where the burner
    // stands, and the charcoal its rake has drawn out.
    piece('SM_Prop_Wood_01', [WOOD[0], 0, WOOD[2]], BURNER.face - 180, 1.02),
    block('dome', 'charred', [RAKED[0], 0, RAKED[2]], [0.34, 0.07, 0.26], 35),
  ];
}

/** What the kiln makes, set out in the yard. */
function charcoal(): Part[] {
  const bag = 0.55;
  // The bale's pivot is at its middle.
  const low = 0.479 * bag;
  return [
    // Straw bales of charcoal, two below and one on top.
    piece('SM_Prop_StrawBag_01', [-1.5, low, 1.2], 80, bag),
    piece('SM_Prop_StrawBag_01', [-1.48, low, 1.7], 93, bag),
    piece('SM_Prop_StrawBag_01', [-1.49, low + 0.42, 1.45], 86, bag),
    // Fresh charcoal stacked, its ends to the south.
    ...stack(1.5, 0.3, 0.62, 3, 4, 0.2, ['charred', 'charred']),
    // Two baskets heaped with it.
    ...heaped(-0.95, 1.65),
    ...heaped(1.3, 1.45),
  ];
}

/** A basket heaped with charcoal, sticks standing out of it. */
function heaped(x: number, z: number): Part[] {
  return [
    piece('SM_Prop_Basket_01', [x, 0, z], 0, 1.05),
    block('dome', 'charred', [x, 0.6, z], [0.46, 0.14, 0.46]),
    // Sticks standing up out of it: [east, south, two leans].
    ...(
      [
        [-0.11, -0.02, 8, 24],
        [0.0, -0.1, -22, 4],
        [0.11, -0.01, 4, -26],
        [-0.03, 0.08, 20, 10],
        [0.07, 0.09, 24, -12],
      ] as const
    ).map(([east, south, back, side], i): Part => ({
      block: 'drum',
      surface: 'charred',
      at: [x + east, 0.55, z + south],
      tilt: [back, side],
      size: [0.09, 0.3 + (i % 3) * 0.04, 0.09],
    })),
  ];
}

const charcoalKiln: BuildingRecipe = {
  key: 'charcoalKiln',
  name: 'Charcoal kiln',
  size: 1,
  tell: 'earth kiln mound with a chimney, fire in a stone arch',
  // Raking the fire's foot, then feeding it, from the one place.
  post: [
    {...BURNER, work: 0, seconds: 9.2},
    {...BURNER, work: 1, seconds: 7.2},
  ],
  smoke: [X, 2.55, -1.3],
  hearth: {
    at: [X, 0.1, MOUTH_Z + 0.06],
    size: [0.68, 0.32],
    flame: 0.7,
    tongues: 24,
    sparks: 2,
  },
  parts: [
    ...mound(),
    ...chimney(),
    ...bare(mouth()),
    ...woodShed(),
    ...bare(tools()),
    ...bare(charcoal()),
  ],
};

export default charcoalKiln;
