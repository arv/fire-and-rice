/**
 * Watchtower, tier I, two tiles square: a tall timber lookout over an open
 * yard. Four legs lean in as they rise, crossed by ties and braces, to a
 * railed plank deck three men high. Over the deck a small, steep thatched
 * hood stands high on its own posts, with knee braces under its beams and
 * its gable and crossed timbers turned to the front, so the tower
 * reads tall and slim. The war drum stands on the deck, the alarm bell
 * hangs at the back, and the yard below is fenced with sharpened stakes
 * and mantlets, with a watch fire by the owner's banner. Nothing is walled, so it stays unlike the fort it upgrades
 * into, and it has no tiles or stone, so it stays unlike the castle.
 *
 * Every timber is the pack's square post (`kitMilitary.ts` `beam`), laid at
 * its slope; the deck, railings, ladders, drum, bell, fire, mantlets, stakes and
 * stock are the pack's too. Still ours: the thatch (tier I keeps the
 * code-drawn thatch) and the owner's banner.
 */
import {flag, piece} from '../../recipes/kit.ts';
import {
  beam,
  brazier,
  firewood,
  mantlet,
  stakes,
} from '../../recipes/kitMilitary.ts';
import type {BuildingRecipe, Part, Vec3} from '../../recipes/types.ts';

/** The tower stands a little north, to leave yard in front of the ladder. */
const NORTH = -0.5;
/** Half the width between the legs, at the ground and under the deck. */
const FOOT = 2;
const WAIST = 1.35;
/** The two ties round the legs, with a cross on each face between them. */
const TIE_LOW = 2.7;
const TIE_HIGH = 5.25;
/** The deck: its underside, its boards' top and half its width. Soldiers
 * stand on it, so it stays where it was. */
const DECK = 5.6;
const FLOOR = DECK + 0.22;
const EDGE = 1.7;
/** The hood's posts stand in the deck's corners, inside the rail. */
const HOOD = EDGE - 0.3;
/**
 * The hood's eaves, high enough over the deck that from the game camera the
 * men at the rail show under them.
 */
const EAVES = 8.4;
/** The ladder: where its foot stands, and how far it leans for each metre. */
const LADDER_FOOT = NORTH + 3.2;
const LADDER_LEAN = (LADDER_FOOT - (NORTH + EDGE + 0.07)) / FLOOR;
/** How far behind the rungs a climber's middle is, in metres. */
const CLIMBER = 0.25;

const DEGREES = 180 / Math.PI;

/** Half the width between the legs at a height below the deck. */
function spread(y: number): number {
  return FOOT - ((FOOT - WAIST) * y) / DECK;
}

/** The point on one leg at a height; `x` and `z` are -1 or 1. */
function leg(x: number, y: number, z: number): Vec3 {
  return [x * spread(y), y, NORTH + z * spread(y)];
}

/** A point on a hood post. */
function hoodPost(x: number, y: number, z: number): Vec3 {
  return [x * HOOD, y, NORTH + z * HOOD];
}

/** A point part of the way from one point to another. */
function between(a: Vec3, b: Vec3, t: number): Vec3 {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

type Corner = readonly [x: -1 | 1, z: -1 | 1];

/** The four corners of a square, in order round it. */
const CORNERS: readonly Corner[] = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
];

/** One corner's leg and hood post, and the face from it to the next. */
function side(here: Corner, next: Corner): Part[] {
  const [x, z] = here;
  const [toX, toZ] = next;
  const tie = EAVES - 0.12;
  return [
    beam(leg(x, 0, z), leg(x, DECK, z), 0.36),
    beam(leg(x, TIE_LOW, z), leg(toX, TIE_LOW, toZ), 0.2),
    beam(leg(x, TIE_HIGH, z), leg(toX, TIE_HIGH, toZ), 0.2),
    beam(leg(x, TIE_LOW, z), leg(toX, TIE_HIGH, toZ), 0.15),
    beam(leg(toX, TIE_LOW, toZ), leg(x, TIE_HIGH, z), 0.15),
    // Below the lower tie only knees, so the yard runs on under the tower.
    beam(
      leg(x, TIE_LOW - 0.9, z),
      between(leg(x, TIE_LOW, z), leg(toX, TIE_LOW, toZ), 0.26),
      0.14,
    ),
    beam(
      leg(toX, TIE_LOW - 0.9, toZ),
      between(leg(toX, TIE_LOW, toZ), leg(x, TIE_LOW, z), 0.26),
      0.14,
    ),
    // The hood: its post, the beam to the next, and a knee each end.
    beam(hoodPost(x, FLOOR, z), hoodPost(x, EAVES, z), 0.2),
    beam(hoodPost(x, tie, z), hoodPost(toX, tie, toZ), 0.18),
    beam(
      hoodPost(x, tie - 0.7, z),
      between(hoodPost(x, tie, z), hoodPost(toX, tie, toZ), 0.22),
      0.12,
    ),
    beam(
      hoodPost(toX, tie - 0.7, toZ),
      between(hoodPost(toX, tie, toZ), hoodPost(x, tie, z), 0.22),
      0.12,
    ),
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
  const width = EDGE * 2;
  /** The pack's railing is 2.5 m long, with its pivot at its left end. */
  const stretch = width / 2.5;
  const rim = DECK - 0.02;
  return [
    // Two bearers on the leg tops carry the boards out past them.
    ...[-WAIST, WAIST].map(z =>
      beam([-EDGE, rim - 0.2, NORTH + z], [EDGE, rim - 0.2, NORTH + z], 0.24),
    ),
    // A rim timber round the edge, under the boards.
    beam([-EDGE, rim, south - 0.1], [EDGE, rim, south - 0.1], 0.2),
    beam([-EDGE, rim, north + 0.1], [EDGE, rim, north + 0.1], 0.2),
    beam([-EDGE + 0.1, rim, north], [-EDGE + 0.1, rim, south], 0.2),
    beam([EDGE - 0.1, rim, north], [EDGE - 0.1, rim, south], 0.2),
    // The pack's plank floor, its pivot at the north-west corner.
    piece('SM_Bld_Base_Floor_Combined_01', [-EDGE, FLOOR - 0.01, north], 0, [
      stretch,
      1.6,
      stretch,
    ]),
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
    // The war drum on its stand at the back corner, clear of the men at the
    // front rail, turned to face the camera.
    piece('SM_Prop_Drum_Stand_01', [-0.95, FLOOR, NORTH - 0.95], 90, 0.85),
    piece('SM_Prop_Drum_01', [-0.95, FLOOR + 0.22, NORTH - 0.95], 90, 0.85),
    // The alarm bell, hung from the back beam: the front is the archers'
    // (lookouts), and a bell there hid one of them from the game's camera.
    piece(
      'SM_Bld_Shrine_02_Bell_01',
      [0.75, EAVES - 0.22, NORTH - HOOD],
      0,
      0.42,
    ),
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

/**
 * The guards' yard: crossed stakes either side of the way to the ladder,
 * mantlets stood ready, a watch fire with wood to feed it, water and a seat.
 * (The trodden earth is the ground's own: render/pathPaint.ts.)
 */
const yard: readonly Part[] = [
  stakes(-2.55, 3.35),
  stakes(2.55, 3.35),
  mantlet(-1.55, 2.05, 15),
  mantlet(1.6, 2.1, -20),
  ...brazier(-2.9, 0.75),
  firewood(-3.05, -0.75, 80),
  piece('SM_Prop_Stool_01', [-2.15, 0, 2.2], 20),
  piece('SM_Prop_Barrel_01', [3, 0, -1.6]),
];

const watchtower: BuildingRecipe = {
  key: 'watchtower',
  name: 'Watchtower',
  size: 2,
  tell: 'tall lookout under a wide high hood, on braced leaning legs',
  // The two at its bows, at the front rail either side of the way up.
  lookouts: [
    {x: -0.8, z: NORTH + 0.9, face: 0, up: FLOOR},
    {x: 0.8, z: NORTH + 0.9, face: 0, up: FLOOR},
  ],
  // Who climbs the ladder: on its rungs, facing it, and up onto the deck
  // through the gap in the rail.
  ladder: [
    {x: 0, z: LADDER_FOOT + CLIMBER, face: 180},
    {
      x: 0,
      z: LADDER_FOOT - FLOOR * LADDER_LEAN + CLIMBER,
      face: 180,
      up: FLOOR,
    },
  ],
  parts: [
    ...tower(),
    ...deck(),
    ...ladder(),
    // A small steep hood, its gable and crossed timbers to the front, so the
    // tower reads tall and slim and the deck shows round it.
    {
      roof: 'thatch',
      at: [0, EAVES, NORTH],
      turn: 90,
      size: [3.3, 3.3, 2.3],
    },
    ...yard,
    flag(-3.1, 2.3, 5.2),
  ],
};

export default watchtower;
