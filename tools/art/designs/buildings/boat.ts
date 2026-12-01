/**
 * The boat that carries goods between harbours. It is a unit, written as a
 * one-tile building so the preview can show it. Bow to the west.
 *
 * The pack has no boat, hull, oar or sail, so those are code blocks; the
 * cargo and the mast are pack pieces. The first part is the water it floats
 * on: the game should leave that one out.
 */
import {block, piece} from '../../recipes/kit.ts';
import type {
  BlockPart,
  BuildingRecipe,
  Part,
  Surface,
  Vec3,
} from '../../recipes/types.ts';

const DEGREES = 180 / Math.PI;

/**
 * A straight timber or rope from `a` to `b`, which are the middles of its
 * bottom edge at each end. `flare` leans its top towards its own south side.
 */
function beam(
  a: Vec3,
  b: Vec3,
  height: number,
  thick: number,
  surface: Surface,
  flare = 0,
  overlap = 0,
): BlockPart {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const run = Math.hypot(dx, dz);
  return {
    block: 'box',
    surface,
    at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    turn: Math.atan2(-dz, dx) * DEGREES,
    tilt: [flare, Math.atan2(dy, run) * DEGREES],
    size: [Math.hypot(run, dy) + overlap, height, thick],
  };
}

/** A station along one plank: x, half the hull's width, and its lower edge. */
type Station = readonly [x: number, half: number, y: number];

/** How high one row of planking stands, and how far it leans out. */
const PLANK = 0.23;
const FLARE = 17;

/** Three rows of planks from the stern to the stem, lowest first. */
const KEEL_ROW: readonly Station[] = [
  [-1.22, 0.32, 0.06],
  [-0.85, 0.43, 0.02],
  [0.4, 0.43, 0.02],
  [0.95, 0.29, 0.05],
  [1.34, 0.02, 0.15],
];
const MIDDLE_ROW: readonly Station[] = [
  [-1.36, 0.39, 0.29],
  [-0.85, 0.52, 0.22],
  [0.4, 0.52, 0.22],
  [1.02, 0.35, 0.27],
  [1.48, 0.02, 0.42],
];
const TOP_ROW: readonly Station[] = [
  [-1.5, 0.45, 0.53],
  [-0.85, 0.6, 0.42],
  [0.4, 0.6, 0.42],
  [1.07, 0.42, 0.49],
  [1.6, 0.02, 0.7],
];

/** Both sides of one row, and the square board that closes it at the stern. */
function row(stations: readonly Station[], surface: Surface): Part[] {
  const sides = [-1, 1].flatMap(side =>
    stations.slice(1).map((to, i) => {
      const from = stations[i]!;
      return beam(
        [from[0], from[2], side * from[1]],
        [to[0], to[2], side * to[1]],
        PLANK,
        0.075,
        surface,
        side * FLARE,
        0.05,
      );
    }),
  );
  const [x, half, y] = stations[0]!;
  return [
    ...sides,
    block('box', surface, [x, y, 0], [0.075, PLANK, half * 2 + 0.07]),
  ];
}

/** The pale cap on the gunwale, which draws the hull's outline from above. */
function rail(): Part[] {
  const lean = PLANK * Math.sin(FLARE / DEGREES);
  const top = ([x, half, y]: Station, side: number): Vec3 => [
    x,
    y + PLANK - 0.025,
    side * (half + lean),
  ];
  return [
    ...[-1, 1].flatMap(side =>
      TOP_ROW.slice(1).map((to, i) =>
        beam(
          top(TOP_ROW[i]!, side),
          top(to, side),
          0.055,
          0.11,
          'cutwood',
          0,
          0.07,
        ),
      ),
    ),
    beam(top(TOP_ROW[0]!, -1), top(TOP_ROW[0]!, 1), 0.055, 0.11, 'cutwood'),
  ];
}

const DECK = 0.43;

/** Half the deck's width at `x`, taken from the middle row of planks. */
function deckHalf(x: number): number {
  const next = MIDDLE_ROW.findIndex(s => s[0] >= x);
  if (next === 0) return MIDDLE_ROW[0]![1];
  if (next < 0) return 0;
  const [a, b] = [MIDDLE_ROW[next - 1]!, MIDDLE_ROW[next]!];
  return a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
}

/** The deck, in short slices that follow the hull's shape. */
function deck(): Part[] {
  const from = -1.42;
  const step = 0.145;
  return Array.from({length: 19}, (_, i) => {
    const x = from + (i + 0.5) * step;
    return block(
      'box',
      'earth',
      [x, DECK - 0.08, 0],
      // A shade of height apart, so that the boards' edges catch the light.
      [step + 0.004, i % 2 ? 0.08 : 0.072, deckHalf(x) * 2 + 0.08],
    );
  }).filter(part => part.size[2] > 0.1);
}

// The sail is square, with its yard braced round to catch a wind on the
// quarter, which also turns its face to the game's camera.
const MAST_X = 0.02;
const BRACE = 66 / DEGREES;
const SAIL_WIDE = 1.9;
const SAIL_FOOT = 1.38;
const SAIL_HEAD = 2.95;
const MAST_TOP = 3.3;

/** A point on the sail in plan: `u` runs -1 to 1 across, `out` ahead of it. */
function onSail(u: number, out: number, y: number): Vec3 {
  const across = (u * SAIL_WIDE) / 2;
  return [
    MAST_X + Math.cos(BRACE) * out + Math.sin(BRACE) * across,
    y,
    Math.sin(BRACE) * out - Math.cos(BRACE) * across,
  ];
}

/** How far ahead of the mast the canvas stands, bellying in the middle. */
const belly = (u: number): number => 0.09 + 0.07 * (1 - u * u);

/** Upright cloths laced side by side, with narrow gaps between them. */
function sail(): Part[] {
  const cloths = 5;
  const panels = Array.from({length: cloths}, (_, i) => {
    const left = (i / cloths) * 2 - 1;
    const right = ((i + 1) / cloths) * 2 - 1;
    const gap = 0.009;
    return beam(
      onSail(left + gap, belly(left), SAIL_FOOT),
      onSail(right - gap, belly(right), SAIL_FOOT),
      SAIL_HEAD - SAIL_FOOT,
      0.035,
      'cloth',
    );
  });
  const spar = (y: number, out: number, thick: number): BlockPart =>
    beam(onSail(-1.06, out, y), onSail(1.06, out, y), thick, thick, 'wood');
  return [
    ...panels,
    // The lacing across the cloths.
    ...[0.34, 0.67].flatMap(share =>
      Array.from({length: cloths}, (_, i) => {
        const left = (i / cloths) * 2 - 1;
        const right = ((i + 1) / cloths) * 2 - 1;
        const y = SAIL_FOOT + share * (SAIL_HEAD - SAIL_FOOT);
        return beam(
          onSail(left, belly(left) + 0.012, y),
          onSail(right, belly(right) + 0.012, y),
          0.025,
          0.035,
          'straw',
        );
      }),
    ),
    // The yard at the head, and the lashing that holds it to the mast.
    spar(SAIL_HEAD - 0.04, 0.12, 0.11),
    beam(
      [MAST_X, SAIL_HEAD - 0.02, 0],
      onSail(0, 0.17, SAIL_HEAD - 0.02),
      0.07,
      0.09,
      'wood',
    ),
    // Sheets from the sail's lower corners down to the rail.
    ...[-1, 1].map(u =>
      beam(
        onSail(u, belly(u), SAIL_FOOT + 0.03),
        [u < 0 ? -0.86 : 0.99, 0.66, u < 0 ? 0.66 : -0.52],
        0.02,
        0.02,
        'wood',
      ),
    ),
  ];
}

/** A straw rice bale lying fore and aft; `y` is what it rests on. */
function bale(x: number, y: number, z: number, turn = 90): Part {
  const scale = 0.43;
  return piece('SM_Prop_StrawBag_01', [x, y + 0.48 * scale, z], turn, scale);
}

/**
 * The same part with east and west swapped. The boat is laid out above with
 * its bow to the east and then turned about like this: with the bow to the
 * west, the face of the sail that the camera sees also faces the sun.
 */
function mirrored(part: Part): Part {
  if ('field' in part) return part;
  const at: Vec3 = [-part.at[0], part.at[1], part.at[2]];
  if ('flag' in part) return {...part, at, turn: 180 - (part.turn ?? 0)};
  if ('roof' in part || 'fish' in part) return {...part, at};
  return {
    ...part,
    at,
    turn: -(part.turn ?? 0),
    ...(part.tilt && {tilt: [part.tilt[0], -part.tilt[1]] as const}),
  };
}

/** The boat and its load, bow to the east. */
function hullAndLoad(): Part[] {
  return [
    ...row(KEEL_ROW, 'charred'),
    ...row(MIDDLE_ROW, 'wood'),
    ...row(TOP_ROW, 'wood'),
    ...rail(),
    ...deck(),
    // The tall raked stem that a Japanese hull ends in.
    beam([1.34, 0.12, 0], [1.82, 1.2, 0], 0.13, 0.14, 'charred'),
    // Crossbeams, their ends standing out through the sides.
    block('box', 'wood', [-1.02, 0.56, 0], [0.11, 0.1, 1.45]),
    block('box', 'wood', [1.02, 0.6, 0], [0.1, 0.1, 1.14]),

    // The big rudder hung on the stern, and its tiller reaching inboard.
    // The blade's width runs aft from the line it is given.
    beam([-1.6, 0.02, 0], [-1.54, 0.5, 0], 0.3, 0.06, 'wood'),
    beam([-1.54, 0.2, 0], [-1.56, 1.02, 0], 0.08, 0.09, 'wood'),
    beam([-1.6, 0.97, 0], [-0.96, 0.95, 0], 0.065, 0.065, 'wood'),

    // The mast, stepped through the deck. Its ropes both run abaft and to
    // the north, where the braced sail leaves room: any other would pass
    // through the canvas.
    piece('SM_Prop_Pole_01', [MAST_X, 0.1, 0], 0, [
      1.7,
      (MAST_TOP - 0.1) / 5.15,
      1.7,
    ]),
    beam([MAST_X, MAST_TOP - 0.1, 0], [-1.49, 0.73, 0], 0.02, 0.02, 'wood'),
    beam([MAST_X, MAST_TOP - 0.1, 0], [-0.4, 0.64, -0.65], 0.02, 0.02, 'wood'),
    ...sail(),

    // The owner's banner at the stern.
    {flag: true, at: [-1.35, DECK, 0.28], turn: 180, height: 1.85},

    // Cargo: rice bales forward of the mast, casks and a chest abaft it.
    bale(0.55, DECK, -0.2),
    bale(0.55, DECK, 0.21),
    bale(0.53, DECK + 0.32, 0.01, 94),
    piece('SM_Prop_Barrel_02', [-0.34, DECK, -0.21], 0, 0.58),
    piece('SM_Prop_Barrel_02', [-0.33, DECK, 0.22], 40, 0.58),
    piece('SM_Prop_Chest_03', [-0.75, DECK, 0], 90, 0.55),
    piece('SM_Gen_Prop_Rope_03', [-1.2, DECK, -0.13], 0, 0.34),
  ];
}

const boat: BuildingRecipe = {
  key: 'boat',
  name: 'Boat',
  size: 1,
  tell: 'a broad white sail over a sharp-bowed hull laden with rice bales',
  parts: [
    // The water: part of the preview only, not of the boat.
    block('box', 'water', [0, 0, 0], [3.96, 0.05, 3.96]),
    ...hullAndLoad().map(mirrored),
  ],
};

export default boat;
