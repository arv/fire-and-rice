/**
 * Charcoal kiln, tier I. An earth-banked clay mound with a stout chimney at
 * the back, and a fire burning in a stone arch at the front (the tell).
 * Wood waits in a low thatch shed on the east; the charcoal lies in the
 * yard as black sticks, in a basket and in straw bales.
 */
import {block, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Surface, Vec3} from '../../recipes/types.ts';

/** The middle of the mound: east to west, and north to south. */
const X = -0.45;
const Z = -0.45;

/** The arch of the firing mouth: its radius, and the height it springs from. */
const ARCH = 0.38;
const SPRING = 0.38;
/** The south face of the black opening. */
const MOUTH_Z = 0.98;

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
    block('box', 'clay', [X, 0, 0.72], [1.1, 0.72, 0.4]),
    lying('clay', [X, SPRING + 0.03, 0.52], 1.1, 0.4, 0.96),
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
    // The fire, burning low in the arch.
    lying('vermilion', [X, 0.12, MOUTH_Z - 0.01], 0.56, 0.02, 0.46),
    ...(
      [
        ['vermilion', -0.17, 0.22, 0.46, 12],
        ['straw', -0.07, 0.2, 0.34, 4],
        ['vermilion', 0.05, 0.24, 0.6, -5],
        ['straw', 0.1, 0.17, 0.4, -9],
        ['vermilion', 0.2, 0.18, 0.36, -16],
      ] as const
    ).map(([surface, east, wide, high, lean], i): Part => ({
      block: 'point',
      surface,
      at: [X + east, 0.03, MOUTH_Z + 0.02 + i * 0.012],
      tilt: [0, lean],
      size: [wide, high, 0.07],
    })),
    // Embers raked out in front.
    lying('charred', [X, 0, MOUTH_Z - 0.02], 0.74, 0.24, 0.1),
    block('dome', 'vermilion', [X - 0.12, 0.02, 1.13], [0.2, 0.09, 0.14]),
    block('dome', 'vermilion', [X + 0.16, 0.02, 1.09], [0.14, 0.07, 0.12]),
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
    ...[-1.55, -0.5].flatMap(z =>
      [-0.53, 0.53].map(east => post(x + east, z, 1.12, 0, 0.26)),
    ),
    {roof: 'thatch', at: [x, 0.94, -1.02], turn: 90, size: [1.5, 1.2, 0.4]},
    // The pack's bundles of split wood, two on two.
    ...[-0.22, 0.22].flatMap(east => [
      piece('SM_Prop_Wood_01', [x + east, 0, -1.3], 90, 0.95),
      piece('SM_Prop_Wood_01', [x + east, 0, -0.78], 90, 0.95),
    ]),
    piece('SM_Prop_Wood_01', [x, 0.34, -1.05], 90, 0.95),
  ];
}

/** The burner's tools: a ladder up to the chimney, rake, tongs, bucket. */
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
    // The rake for the embers, leaning on the mound by the mouth.
    {
      piece: 'SM_Prop_Rake_01',
      at: [X + 0.82, 1.0, 0.62],
      turn: -20,
      tilt: [-14, 0],
    },
    piece('SM_Prop_Tool_Tongs_01', [X - 0.75, 0.02, 1.3], 70),
    piece('SM_Prop_Bucket_01', [X + 0.7, 0, 1.25], 30, 0.75),
  ];
}

/** What the kiln makes, set out in the yard. */
function charcoal(): Part[] {
  const bag = 0.5;
  // The bale's pivot is at its middle.
  const low = 0.479 * bag;
  return [
    // Straw bales, two below and one on top.
    piece('SM_Prop_StrawBag_01', [-1.5, low, 1.22], 80, bag),
    piece('SM_Prop_StrawBag_01', [-1.48, low, 1.68], 93, bag),
    piece('SM_Prop_StrawBag_01', [-1.49, low + 0.38, 1.45], 86, bag),
    // Fresh charcoal: black sticks, and a basket heaped with them.
    ...stack(1.38, 0.86, 0.66, 3, 5, 0.19, ['charred', 'charred']),
    piece('SM_Prop_Basket_01', [0.55, 0, 1.5], 0, 1.05),
    block('dome', 'charred', [0.55, 0.6, 1.5], [0.44, 0.1, 0.44]),
    // Sticks of it standing up out of the basket: [east, south, two leans].
    ...(
      [
        [-0.11, -0.02, 8, 24],
        [0.0, -0.1, -22, 4],
        [0.11, -0.01, 4, -26],
        [-0.03, 0.08, 20, 10],
        [0.07, 0.09, 24, -12],
        [0.01, 0.0, -4, -3],
      ] as const
    ).map(([east, south, back, side], i): Part => ({
      block: 'drum',
      surface: 'charred',
      at: [0.55 + east, 0.55, 1.5 + south],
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
  post: {x: -0.45, z: 1.4, face: 180},
  smoke: [X, 2.55, -1.3],
  parts: [
    // The bank of earth, and the clay crown above it.
    block('dome', 'earth', [X, 0, Z], [2.75, 0.92, 2.7]),
    block('dome', 'clay', [X, 0, Z - 0.02], [2.34, 1.6, 2.34], 18),
    block('dome', 'earth', [X - 0.82, 0, Z - 0.68], [1.0, 0.7, 1.1], 30),
    block('dome', 'mud', [X + 0.86, 0, Z - 0.55], [0.8, 0.5, 0.95], -20),
    ...chimney(),
    ...mouth(),
    ...woodShed(),
    ...tools(),
    ...charcoal(),
  ],
};

export default charcoalKiln;
