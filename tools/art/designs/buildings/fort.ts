/**
 * The fort, tier I, two tiles square: the step between the watchtower and the
 * castle on the same ground. The watchtower's lookout comes down to stand over
 * a gate, a stockade taller than a man closes the yard, and a long thatched
 * hall houses the garrison. All timber and earth: the stone base and the
 * stacked roofs are the castle's.
 */
import {block, flag, house, palisade, piece} from '../../recipes/kit.ts';
import type {
  BlockPart,
  BuildingRecipe,
  Part,
  Surface,
  Vec3,
} from '../../recipes/types.ts';

/** From the middle to the line of the stockade. */
const WALL = 3.65;
const STAKE = 2.3;
/** Half the gap in the south side, where the gatehouse stands. */
const GAP = 1.5;

/** The gatehouse posts: half the width between them, front and back. */
const POST_X = 1.33;
const FRONT = 3.55;
const BACK = 2.4;
/** The deck over the gate: its underside, its boards' top and its middle. */
const DECK = 2.75;
const FLOOR = DECK + 0.2;
const DECK_Z = 3;
const EAVES = 4.75;

/**
 * The garrison's hall, on a plank floor down the west side. It keeps to one
 * side so its roof stands apart from the gatehouse's, with open yard beside it.
 */
const HALL_X = -1.9;
const HALL_Z = -1.4;
const HALL_FLOOR = 0.3;

const DEGREES = 180 / Math.PI;

function box(surface: Surface, at: Vec3, size: Vec3, turn = 0): BlockPart {
  return block('box', surface, at, size, turn);
}

/** A thicker, taller stake where two sides of the stockade meet. */
function cornerStake(x: number, z: number): Part[] {
  return [
    block('drum', 'wood', [x, 0, z], [0.5, 2.85, 0.5]),
    block('point', 'wood', [x, 2.85, z], [0.5, 0.45, 0.5]),
  ];
}

function stockade(): Part[] {
  const south = (WALL + GAP) / 2;
  /** The rails that lash the stakes together run round the outside. */
  const out = WALL + 0.19;
  const rail = 1.65;
  return [
    ...palisade([-WALL, -WALL], [WALL, -WALL], STAKE),
    ...palisade([-WALL, -WALL], [-WALL, WALL], STAKE),
    ...palisade([WALL, -WALL], [WALL, WALL], STAKE),
    ...palisade([-WALL, WALL], [-GAP, WALL], STAKE),
    ...palisade([GAP, WALL], [WALL, WALL], STAKE),
    ...[-1, 1].flatMap(x => [
      ...cornerStake(x * WALL, WALL),
      ...cornerStake(x * WALL, -WALL),
      box('wood', [x * south, rail, out], [WALL - GAP, 0.14, 0.1]),
      box('wood', [x * out, rail, 0], [0.1, 0.14, WALL * 2]),
    ]),
    box('wood', [0, rail, -out], [WALL * 2, 0.14, 0.1]),
  ];
}

/** The pack's heavy barred doors, with planks behind so the gate is shut. */
function doors(): Part[] {
  const face = 3.63;
  return [
    box('earth', [0, 0, face - 0.13], [2.32, 2.45, 0.08]),
    // Each leaf hangs from its inner edge, a little above its middle.
    piece('SM_Bld_Gate_Dobei_03_Door_L', [0, 1.34, face]),
    piece('SM_Bld_Gate_Dobei_03_Door_R', [0, 1.34, face]),
  ];
}

/**
 * A breast-high plank screen along one edge of the deck, with a cap rail and
 * arrow slits. `at` is the middle of its foot.
 */
function screen(at: Vec3, length: number, turn = 0): Part[] {
  const [x, y, z] = at;
  const radians = turn / DEGREES;
  const along = (offset: number, up: number): Vec3 => [
    x + Math.cos(radians) * offset,
    y + up,
    z - Math.sin(radians) * offset,
  ];
  const bays = Math.max(1, Math.round(length / 0.8));
  const bay = length / bays;
  const parts: Part[] = [
    box('wood', at, [length, 0.78, 0.1], turn),
    box('wood', along(0, 0.78), [length + 0.08, 0.12, 0.2], turn),
  ];
  for (let i = 0; i <= bays; i++) {
    parts.push(
      box('earth', along(i * bay - length / 2, 0), [0.12, 0.8, 0.15], turn),
    );
  }
  for (let i = 0; i < bays; i++) {
    parts.push(
      box(
        'charred',
        along((i + 0.5) * bay - length / 2, 0.24),
        [0.11, 0.36, 0.12],
        turn,
      ),
    );
  }
  return parts;
}

/** The tell: a roofed lookout straddling the gate. */
function gatehouse(): Part[] {
  const posts = [-POST_X, POST_X].flatMap(x => [
    box('wood', [x, 0, FRONT], [0.36, DECK, 0.36]),
    box('wood', [x, 0, BACK], [0.36, DECK, 0.36]),
  ]);
  const hoodTie = EAVES - 0.2;
  return [
    ...posts,
    // Two heavy beams carry the boards; the front one is the gate's lintel.
    box('wood', [0, DECK - 0.24, FRONT + 0.05], [3.4, 0.24, 0.36]),
    box('wood', [0, DECK - 0.24, BACK], [3.4, 0.24, 0.3]),
    box('wood', [0, DECK, DECK_Z], [3.4, FLOOR - DECK, 1.76]),
    ...screen([0, FLOOR, 3.8], 3.36),
    // The back screen leaves a gap where the ladder comes up.
    ...screen([-0.68, FLOOR, 2.2], 2),
    ...screen([1.45, FLOOR, 2.2], 0.46),
    ...screen([-1.63, FLOOR, DECK_Z], 1.6, 90),
    ...screen([1.63, FLOOR, DECK_Z], 1.6, 90),
    // The hood on four posts, as the watchtower had.
    ...[-1.5, 1.5].flatMap(x => [
      box('wood', [x, FLOOR, 2.38], [0.2, EAVES + 0.3 - FLOOR, 0.2]),
      box('wood', [x, FLOOR, 3.62], [0.2, EAVES + 0.3 - FLOOR, 0.2]),
      box('wood', [x, hoodTie, DECK_Z], [0.14, 0.15, 1.24]),
    ]),
    box('wood', [0, hoodTie, 2.38], [3, 0.15, 0.15]),
    box('wood', [0, hoodTie, 3.62], [3, 0.15, 0.15]),
    {roof: 'thatch', at: [0, EAVES, DECK_Z], size: [3.6, 1.96, 1.15]},
    // The watchtower's alarm bell, still hung from the front beam.
    piece('SM_Bld_Shrine_02_Bell_01', [0.7, hoodTie + 0.02, 3.62], 0, 0.4),
    {
      piece: 'SM_Prop_Ladder_01',
      at: [0.75, 0, 1],
      tilt: [Math.atan((BACK - 0.24 - 1) / FLOOR) * DEGREES, 0],
      scale: [1, 1.16, 1],
    },
  ];
}

function hall(): Part[] {
  return [
    box('wood', [HALL_X, 0, HALL_Z], [2.75, HALL_FLOOR, 3.95]),
    box('wood', [HALL_X, 0, HALL_Z + 2.15], [1.2, 0.15, 0.36]),
    // The ridge runs north to south, so the gable and door face the gate.
    ...house({
      at: [HALL_X, HALL_FLOOR, HALL_Z],
      size: [2.4, 3.6],
      height: 2.4,
      front: ['door'],
      back: ['plain'],
      left: ['plain', 'plain'],
      right: ['slats', 'slats'],
      rise: 1.5,
      eaves: [0.4, 0.45],
      ridge: 'z',
    }),
  ];
}

/**
 * A standing spear. The pack's pivot is at the grip, so lift it to put the
 * butt on the ground.
 */
function spear(x: number, z: number): Part {
  return piece('SM_Wep_Spear_02', [x, 0.98, z], 90);
}

/** A rail on two posts with the garrison's spears stood against it. */
function spearStand(x: number, z: number): Part[] {
  return [
    box('wood', [x - 0.75, 0, z - 0.08], [0.12, 1.15, 0.12]),
    box('wood', [x + 0.75, 0, z - 0.08], [0.12, 1.15, 0.12]),
    box('wood', [x, 1.05, z - 0.08], [1.7, 0.1, 0.1]),
    ...[-0.5, -0.17, 0.17, 0.5].map(dx => spear(x + dx, z)),
  ];
}

/** Trodden earth in overlapping patches, as under the watchtower. */
const yard: readonly Part[] = [
  block('drum', 'earth', [0, 0, 0.3], [6.8, 0.03, 6.2]),
  block('drum', 'earth', [-1.2, 0, 1.4], [4, 0.035, 3.6], 15),
  block('drum', 'earth', [1.5, 0, 0.8], [3.6, 0.04, 4], -10),
  // The way in.
  box('earth', [0, 0, 3.84], [2.3, 0.03, 0.3]),
];

/** What the garrison keeps at hand, in the open side of the yard. */
const stores: readonly Part[] = [
  ...spearStand(1.7, -3),
  // Standing shields, ready to be carried out to the wall.
  piece('SM_Prop_Shield_01', [0.15, 0, -2.55], 0, 0.9),
  piece('SM_Prop_Shield_01', [2.75, 0, -1.75], -70, 0.9),
  piece('SM_Prop_StrawBag_Pile_01', [2.55, 0, 0.1], 80, 0.8),
  piece('SM_Prop_Target_01', [1.15, 0, -1.2], -25),
  piece('SM_Prop_Barrel_01', [-2.85, 0, 1.7]),
  piece('SM_Prop_Brazier_01', [2.85, 0, 2.2]),
  piece('SM_Prop_Brazier_01_Insert_01', [2.85, 0, 2.2]),
];

const fort: BuildingRecipe = {
  key: 'fort',
  name: 'Fort',
  size: 2,
  tell: 'roofed lookout over the gate of a tall stockade',
  parts: [
    ...yard,
    ...stockade(),
    ...doors(),
    ...gatehouse(),
    ...hall(),
    ...stores,
    {flag: true, at: [-2.75, 0, 3.05], turn: 180, height: 4.8},
    flag(2.75, 3.05, 4.8),
  ],
};

export default fort;
