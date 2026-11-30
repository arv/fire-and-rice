/**
 * Watchtower, tier I, two tiles square: a tall timber lookout over an open
 * yard. Four legs lean in as they rise to a railed deck three men high,
 * under a small thatched hood. The ground under it is left open and nothing
 * is walled, so it stays unlike the fort it upgrades into.
 */
import {block, flag, logStack, piece} from '../../recipes/kit.ts';
import type {
  BlockPart,
  BuildingRecipe,
  Part,
  Vec3,
} from '../../recipes/types.ts';

/** The tower stands a little north, to leave yard in front of the ladder. */
const NORTH = -0.5;
/** Half the width between the legs, at the ground and under the deck. */
const FOOT = 2;
const WAIST = 1.35;
/** The two ties round the legs, with a cross on each face between them. */
const TIE_LOW = 2.7;
const TIE_HIGH = 5.25;
/** The deck: its underside, its boards' top and half its width. */
const DECK = 5.6;
const FLOOR = DECK + 0.22;
const EDGE = 1.7;
/** The hood's posts stand inside the rail, so the deck shows round it. */
const HOOD = 1.05;
const EAVES = 7.75;
/** The ladder: where its foot stands, and how far it leans for each metre. */
const LADDER_FOOT = NORTH + 3.2;
const LADDER_LEAN = (LADDER_FOOT - (NORTH + EDGE + 0.07)) / FLOOR;

const DEGREES = 180 / Math.PI;

/** A square timber from the middle of one end to the middle of the other. */
function timber(from: Vec3, to: Vec3, thick: number): BlockPart {
  const x = to[0] - from[0];
  const y = to[1] - from[1];
  const z = to[2] - from[2];
  const length = Math.hypot(x, y, z);
  return {
    block: 'box',
    surface: 'wood',
    // A box stands on its base: lay it along its own height.
    at: from,
    size: [thick, length, thick],
    tilt: [Math.atan2(z, y) * DEGREES, -Math.asin(x / length) * DEGREES],
  };
}

/** Half the width between the legs at a height below the deck. */
function spread(y: number): number {
  return FOOT - ((FOOT - WAIST) * y) / DECK;
}

/** The point on one leg at a height; `x` and `z` are -1 or 1. */
function leg(x: number, y: number, z: number): Vec3 {
  return [x * spread(y), y, NORTH + z * spread(y)];
}

type Corner = readonly [x: -1 | 1, z: -1 | 1];

/** The four corners of a square, in order round it. */
const CORNERS: readonly Corner[] = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
];

/** A short brace from a leg up to the lower tie, toward the next leg. */
function knee([x, z]: Corner, [toX, toZ]: Corner): BlockPart {
  const [x0, , z0] = leg(x, TIE_LOW, z);
  const [x1, , z1] = leg(toX, TIE_LOW, toZ);
  const reach = 0.24;
  return timber(
    leg(x, TIE_LOW - 0.85, z),
    [x0 + (x1 - x0) * reach, TIE_LOW, z0 + (z1 - z0) * reach],
    0.13,
  );
}

/** One corner's leg and hood post, and the face from it to the next. */
function side(here: Corner, next: Corner): Part[] {
  const [x, z] = here;
  const [toX, toZ] = next;
  const hoodPost = (cx: number, y: number, cz: number): Vec3 => [
    cx * HOOD,
    y,
    NORTH + cz * HOOD,
  ];
  return [
    timber(leg(x, 0, z), leg(x, DECK, z), 0.32),
    timber(leg(x, TIE_LOW, z), leg(toX, TIE_LOW, toZ), 0.18),
    timber(leg(x, TIE_HIGH, z), leg(toX, TIE_HIGH, toZ), 0.18),
    timber(leg(x, TIE_LOW, z), leg(toX, TIE_HIGH, toZ), 0.14),
    timber(leg(toX, TIE_LOW, toZ), leg(x, TIE_HIGH, z), 0.14),
    // Below the lower tie only knees, so the yard runs on under the tower.
    knee(here, next),
    knee(next, here),
    timber(hoodPost(x, FLOOR, z), hoodPost(x, EAVES + 0.45, z), 0.2),
    timber(hoodPost(x, EAVES - 0.1, z), hoodPost(toX, EAVES - 0.1, toZ), 0.15),
  ];
}

function tower(): Part[] {
  return CORNERS.flatMap((corner, i) =>
    side(corner, CORNERS[(i + 1) % CORNERS.length]!),
  );
}

function deck(): Part[] {
  const south = NORTH + EDGE;
  const north = NORTH - EDGE;
  /** The pack's railing is 2.5 m long, with its pivot at its left end. */
  const stretch = (EDGE * 2) / 2.5;
  return [
    // Two bearers on the leg tops carry the boards out past them.
    ...[-WAIST, WAIST].map(z =>
      block('box', 'wood', [0, DECK - 0.2, NORTH + z], [EDGE * 2, 0.2, 0.24]),
    ),
    block('box', 'wood', [0, DECK, NORTH], [EDGE * 2, 0.22, EDGE * 2]),
    // Two half lengths on the south leave a gap where the ladder comes up.
    piece('SM_Bld_Railing_Half_01', [-EDGE, FLOOR, south - 0.07], 0),
    piece('SM_Bld_Railing_Half_01', [EDGE - 1.25, FLOOR, south - 0.07], 0),
    piece('SM_Bld_Railing_01', [EDGE, FLOOR, north + 0.07], 180, [
      stretch,
      1,
      1,
    ]),
    piece('SM_Bld_Railing_01', [EDGE - 0.07, FLOOR, south], 90, [
      stretch,
      1,
      1,
    ]),
    piece('SM_Bld_Railing_01', [-EDGE + 0.07, FLOOR, north], -90, [
      stretch,
      1,
      1,
    ]),
  ];
}

/** Two of the pack's 3 m ladders end to end, so the rungs stay close. */
function ladder(): Part[] {
  const top = FLOOR + 0.85;
  const length = Math.hypot(top, top * LADDER_LEAN) / 2;
  return [0, top / 2].map(y => ({
    piece: 'SM_Prop_Ladder_01',
    at: [0, y, LADDER_FOOT - y * LADDER_LEAN] as const,
    tilt: [-Math.atan(LADDER_LEAN) * DEGREES, 0] as const,
    scale: [1, length / 3.01, 1] as const,
  }));
}

/** Trodden earth in overlapping patches, each a hair higher than the last. */
const yard: readonly Part[] = [
  block('drum', 'earth', [0, 0, NORTH], [6.6, 0.03, 5.8]),
  block('drum', 'earth', [0.3, 0, 1.8], [5.4, 0.035, 4], 12),
  block('drum', 'earth', [-2.2, 0, -0.4], [3, 0.025, 3.8], -8),
  block('drum', 'earth', [2.2, 0, -1.2], [3, 0.04, 3.4], 20),
];

const watchtower: BuildingRecipe = {
  key: 'watchtower',
  name: 'Watchtower',
  size: 2,
  tell: 'tall lookout on leaning legs over an open yard',
  parts: [
    ...yard,
    ...tower(),
    ...deck(),
    ...ladder(),
    {roof: 'thatch', at: [0, EAVES, NORTH], size: [3.1, 2.9, 1.3]},
    // The alarm bell, hung from the front beam beside the way up.
    piece(
      'SM_Bld_Shrine_02_Bell_01',
      [0.55, EAVES - 0.16, NORTH + HOOD],
      0,
      0.4,
    ),
    // The guards' yard: a watch fire, wood to feed it, water and a seat.
    piece('SM_Prop_Brazier_01', [2.5, 0, 2.3]),
    piece('SM_Prop_Brazier_01_Insert_01', [2.5, 0, 2.3]),
    ...logStack(-3, -1, 1.5, 2, 0.3, -90),
    piece('SM_Prop_Stool_01', [1.9, 0, 2.8], 20),
    piece('SM_Prop_Barrel_01', [3, 0, -1.3]),
    flag(-3, 2.4, 4.6),
  ],
};

export default watchtower;
