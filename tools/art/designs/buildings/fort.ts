/**
 * The fort, tier I, two tiles square: the step between the watchtower and the
 * castle on the same ground. A stockade taller than a man closes the yard;
 * the watchtower's lookout comes down to stand over the gate, behind red
 * slatted breastworks; and at the back a two-storey keep rises over both, its
 * thatched lookout storey crossing the hall roof below. The yard is a
 * garrison's: racks of spears, an armour stand, a straw target, mantlets
 * and fires by the gate. All timber and thatch: the stone base and the tiled
 * roofs are the castle's.
 *
 * The pack's own: every post and beam, the plank decks, the breastworks
 * (`SM_Bld_Platform_Wall_01`), the keep's walls, the gate leaves, the ladder,
 * the bell and everything in the yard. Still ours: the stockade (the pack's
 * fences read as a garden wall or a ranch), the thatch (tier I keeps the
 * code-drawn thatch), and the plank backing that shuts the gate.
 */
import {block, house, palisade, piece, post} from '../../recipes/kit.ts';
import {
  beam,
  brazier,
  firewood,
  mantlet,
  spearRack,
} from '../../recipes/kitMilitary.ts';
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
/** The deck over the gate: its underside, its boards' top and its middle.
 * Soldiers stand on it, so it stays where it was. */
const DECK = 2.75;
const FLOOR = DECK + 0.2;
const DECK_Z = 3;
/** The hood's eaves, high enough that from the game camera the men at the
 * front breastwork show under them. */
const EAVES = 5.3;

/** The keep's tower: its middle, its ground storey's floor and height, and
 * the lookout storey's floor, where the lower roof's slope passes the
 * lookout's front and back walls. */
const KEEP_Z = -1.95;
const KEEP_FLOOR = 0.3;
const HALL_HIGH = 2.5;
const LOOKOUT_FLOOR = 3.3;
const LOOKOUT_HIGH = 2.8;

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
      beam([x * GAP, rail, out], [x * WALL, rail, out], 0.14),
      beam([x * out, rail, -WALL], [x * out, rail, WALL], 0.14),
    ]),
    beam([-WALL, rail, -out], [WALL, rail, -out], 0.14),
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
 * The pack's slatted breastwork, 2.5 m long and 1.3 m high with its pivot at
 * its left end, stretched to a length. `turn` 0 runs it east.
 */
function breastwork(at: Vec3, length: number, turn = 0): Part {
  return piece('SM_Bld_Platform_Wall_01', at, turn, [length / 2.5, 0.85, 1]);
}

/** A roofed fighting deck straddling the gate, as the watchtower had. */
function gatehouse(): Part[] {
  const hoodTie = EAVES - 0.2;
  const half = 1.7;
  const south = DECK_Z + 0.88;
  const north = DECK_Z - 0.88;
  return [
    ...[-POST_X, POST_X].flatMap(x => [
      post(x, FRONT, DECK, 0, 0.42),
      post(x, BACK, DECK, 0, 0.42),
    ]),
    // Two heavy beams carry the boards; the front one is the gate's lintel.
    beam(
      [-half, DECK - 0.36, FRONT + 0.05],
      [half, DECK - 0.36, FRONT + 0.05],
      0.36,
    ),
    beam([-half, DECK - 0.3, BACK], [half, DECK - 0.3, BACK], 0.3),
    piece('SM_Bld_Base_Floor_Combined_01', [-half, FLOOR - 0.01, north], 0, [
      (half * 2) / 2.5,
      2,
      1.76 / 2.5,
    ]),
    // Breastworks round the deck, with a gap at the back where the ladder
    // comes up.
    breastwork([-half, FLOOR, south - 0.08], half * 2),
    breastwork([half - 0.08, FLOOR, south], 1.76, 90),
    breastwork([-half + 0.08, FLOOR, north], 1.76, -90),
    breastwork([half, FLOOR, north + 0.08], 0.55, 180),
    breastwork([-0.35, FLOOR, north + 0.08], half - 0.35, 180),
    // The hood on four posts, as the watchtower had.
    ...[-1.5, 1.5].flatMap(x => [
      post(x, 2.38, EAVES + 0.3 - FLOOR, FLOOR, 0.22),
      post(x, 3.62, EAVES + 0.3 - FLOOR, FLOOR, 0.22),
      beam([x, hoodTie, 2.38], [x, hoodTie, 3.62], 0.15),
    ]),
    beam([-1.5, hoodTie, 2.38], [1.5, hoodTie, 2.38], 0.15),
    beam([-1.5, hoodTie, 3.62], [1.5, hoodTie, 3.62], 0.15),
    {roof: 'thatch', at: [0, EAVES, DECK_Z], size: [3.7, 1.9, 1.1]},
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

/** A storey's walls without the code roof the kit would add. */
function storey(spec: Omit<Parameters<typeof house>[0], 'rise'>): Part[] {
  return house({...spec, rise: 1}).filter(part => !('roof' in part));
}

/**
 * The keep: a square tower on a low plank floor, with a narrower lookout
 * storey on its ridge. The lookout's roof turns its gable to the gate, so
 * from the game camera it stands over the gatehouse as the fort's tallest
 * thing, and the yard either side of it stays open.
 */
function keep(): Part[] {
  const hallTop = KEEP_FLOOR + HALL_HIGH;
  return [
    // The plank floor, a step up from the yard.
    piece(
      'SM_Bld_Base_Floor_Combined_01',
      [-1.55, KEEP_FLOOR, KEEP_Z - 1.35],
      0,
      [3.1 / 2.5, 3, 2.7 / 2.5],
    ),
    piece('SM_Bld_Steps_01', [0, 0, KEEP_Z + 1.8], 0, [0.9, 0.6, 0.7]),
    ...storey({
      at: [0, KEEP_FLOOR, KEEP_Z],
      size: [2.8, 2.4],
      height: HALL_HIGH,
      front: ['door'],
      back: ['lattice'],
      left: ['lattice'],
      right: ['lattice'],
    }),
    {roof: 'thatch', at: [0, hallTop - 0.25, KEEP_Z], size: [3.7, 3.3, 1.4]},
    ...storey({
      at: [0, LOOKOUT_FLOOR, KEEP_Z],
      size: [2, 1.5],
      height: LOOKOUT_HIGH,
      front: ['lattice'],
      back: ['lattice'],
      left: ['lattice'],
      right: ['lattice'],
    }),
    {
      roof: 'thatch',
      at: [0, LOOKOUT_FLOOR + LOOKOUT_HIGH - 0.25, KEEP_Z],
      turn: 90,
      size: [2.7, 3, 1.6],
    },
  ];
}

/** Trodden earth in front of the gate; the yard's is the ground's own. */
const way: readonly Part[] = [box('earth', [0, 0, 3.84], [2.3, 0.03, 0.3])];

/** What the garrison keeps at hand, round the open yard. */
const yard: readonly Part[] = [
  // Spears racked against the west stockade, facing the yard.
  ...spearRack(-3.05, 0.4, 90),
  // Armour on its stand, by the keep's door.
  piece('SM_Prop_Armor_Stand_02', [1.9, 0, 0.35], -25),
  piece('SM_Prop_Armor_Stand_02_Insert_01', [1.9, 0, 0.35], -25),
  // The archers' straw target, east of the keep.
  piece('SM_Prop_Target_01', [2.65, 0, -1.8], -70),
  // Mantlets stood ready to be carried out to the wall.
  mantlet(-2.75, -2.6, 90),
  mantlet(3, 1.6, -90),
  // The watch fires inside the gate, and wood for them.
  ...brazier(-1.95, 2.85),
  ...brazier(1.95, 2.85),
  firewood(-1.9, 0.6, 20),
  piece('SM_Prop_Barrel_01', [-2.6, 0, -1.55]),
];

const fort: BuildingRecipe = {
  key: 'fort',
  name: 'Fort',
  size: 2,
  tell: 'stockade with a gate lookout and a two-storey keep rising behind',
  parts: [
    ...way,
    ...stockade(),
    ...doors(),
    ...gatehouse(),
    ...keep(),
    ...yard,
    {flag: true, at: [-2.75, 0, 3.05], turn: 180, height: 4.8},
    {flag: true, at: [2.75, 0, 3.05], height: 4.8},
  ],
};

export default fort;
