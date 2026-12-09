/**
 * Swordsmith, tier III: smaller and finer than the smithy. A smith's forge
 * is closed, dark and kept pure like a shrine, so this is a small house, not
 * an open yard: a steep gable of the pack's grey-blue tiles to the front with a
 * gilt ridge end, a raised floor with a red deck and steps up to the sliding
 * door, and over the door a sacred straw rope hung with the pack's paper
 * streamers. Beside the house, under its eaves, the finished blades stand on
 * their stands before a folding screen; in the yard in front of them are the
 * low anvil the blade is trued on and the stone it is polished on.
 *
 * Still made by our code, because the pack has nothing for them: the straw
 * rope, the dark under the raised floor, the forge's clay hearth just inside
 * the door, the water in the pail and the gilt of the ridge end (the export
 * left the pack's gold black). The fire in the forge is the game's
 * (src/render/art/forgeFire.ts).
 */
import {FIRE_WORK, fromPlace} from '../../recipes/fireWork.ts';
import {bare, block, piece} from '../../recipes/kit.ts';
import {
  charcoalBasket,
  ridgeY,
  tiledHouse,
  waterBucket,
} from '../../recipes/kitCrafts.ts';
import type {BuildingRecipe, Part, WorkPlace} from '../../recipes/types.ts';

/** The middle of the house, east to west and north to south. */
const MID = -0.4;
const MID_Z = -0.6;
const WIDTH = 2.6;
const DEPTH = 2.2;
/** The floor stands this high, on posts. */
const FLOOR = 0.3;
const WALL = 2.4;
const RUN = 1.7;
const RISE = 1.75;
const ALONG = 0.3;
const RIDGE = ridgeY(FLOOR + WALL, WIDTH / 2, RUN, RISE);
const FRONT = MID_Z + DEPTH / 2;
const GABLE_Z = FRONT + ALONG;

/** How far in from the door the forge has room, before the dark. */
const ROOM = 0.8;
/** The forge, just inside the open half of the door: the middle of the top
 * of its charcoal. */
const FORGE: readonly [number, number, number] = [
  MID + 0.4,
  FLOOR + 0.1,
  FRONT - 0.5,
];

/**
 * Where the swordsmith works, out in the yard where the game camera sees it:
 * kneeling at the low anvil to its west, side on, to true the blade with
 * light taps; kneeling at the stone to the south-east to polish it; and
 * standing to look along its edge against the light.
 */
const KNEELING: WorkPlace = {x: 1.1, z: 1.35, face: 270};
const POLISHING: WorkPlace = {...KNEELING, face: 30};
const SIGHTING: WorkPlace = {...KNEELING, face: 75};
const ANVIL = fromPlace(KNEELING, FIRE_WORK.bladeAnvil);
const STONE = fromPlace(POLISHING, FIRE_WORK.bladeStone);
/** The whetstone, as the pack makes it, and how big it is here. */
const STONE_SCALE = 1.2;
const STONE_HIGH = 0.113 * STONE_SCALE;

/** In front of the door, where the rope hangs. */
const ROPE_Z = FRONT + 0.2;

/** Where the rope is tied and how thick it is there: [x, y, thickness]. */
const ROPE: readonly (readonly [number, number, number])[] = [
  [MID - 1.1, 2.55, 0.1],
  [MID - 0.55, 2.4, 0.15],
  [MID, 2.35, 0.2],
  [MID + 0.55, 2.4, 0.15],
  [MID + 1.1, 2.55, 0.1],
];

/** The shimenawa: a straw rope, thick in the middle, sagging between posts. */
function sacredRope(): Part[] {
  return ROPE.slice(1).map((to, i): Part => {
    const from = ROPE[i]!;
    const dx = to[0] - from[0];
    const dy = from[1] - to[1];
    return {
      block: 'drum',
      surface: 'straw',
      // A drum stands on its base, so tip it over from the right-hand end.
      at: [to[0], to[1], ROPE_Z],
      tilt: [0, (Math.atan2(dx, dy) * 180) / Math.PI],
      size: [
        Math.max(from[2], to[2]),
        Math.hypot(dx, dy) + 0.03,
        Math.max(from[2], to[2]),
      ],
    };
  });
}

/** The pack's paper streamers, hanging from the rope. */
function streamers(): Part[] {
  return [MID - 0.62, MID - 0.05, MID + 0.5].map(x =>
    piece('SM_Prop_Prayer_Paper_04', [x, 1.75, ROPE_Z + 0.06], 0, 0.45),
  );
}

/** A low clay hearth sunk in the floor, full of charcoal: the game draws
 * its fire (src/render/art/forgeFire.ts). */
function forge(): Part[] {
  const [x, y, z] = FORGE;
  return [
    block('box', 'mud', [x, FLOOR, z], [0.62, y - FLOOR - 0.02, 0.44]),
    block('box', 'charred', [x, y - 0.03, z], [0.5, 0.03, 0.32]),
  ];
}

function house(): Part[] {
  const deck = 0.6;
  return [
    // The dark under the raised floor, and the posts it stands on.
    block('box', 'charred', [MID, 0, MID_Z], [WIDTH - 0.3, FLOOR, DEPTH - 0.3]),
    ...tiledHouse(
      {
        at: [MID, FLOOR, MID_Z],
        size: [WIDTH, DEPTH],
        height: WALL,
        front: [],
        back: ['plain'],
        left: ['slats'],
        right: ['window'],
        ridge: 'z',
      },
      {run: RUN, rise: RISE, along: ALONG, overhang: 0.75, colour: 'blue'},
    ),
    // The front: the pack's sliding door, half open on the dark.
    piece('SM_Bld_Sliding_Door_04', [MID - WIDTH / 2, FLOOR, FRONT], 0, [
      WIDTH / 2.5,
      WALL / 3.014,
      1,
    ]),
    // The dark inside, back from the door so that the forge shows in it.
    block(
      'box',
      'charred',
      [MID, FLOOR + 0.02, MID_Z - ROOM / 2],
      [WIDTH - 0.4, WALL - 0.3, DEPTH - 0.4 - ROOM],
    ),
    ...forge(),
    // A red deck along the front and steps down from the door.
    piece('SM_Bld_Floor_01', [MID - WIDTH / 2, FLOOR - 0.1, FRONT], 0, [
      WIDTH / 2.5,
      1,
      deck / 2.5,
    ]),
    piece(
      'SM_Bld_Steps_01',
      [MID, 0, FRONT + deck + 0.5],
      180,
      [0.9, 0.57, 0.6],
    ),
    // The gilt end of the ridge, over the gable.
    {
      piece: 'SM_Bld_Roof_Trim_Cap_01',
      at: [MID, RIDGE - 0.2, GABLE_Z - 0.1],
      turn: 0,
      scale: 0.45,
      surface: 'straw',
    },
    // A lantern by the door.
    piece('SM_Prop_Lantern_Wall_01', [MID + 0.95, 1.85, FRONT + 0.12]),
    ...sacredRope(),
    ...streamers(),
  ];
}

const swordsmith: BuildingRecipe = {
  key: 'swordsmith',
  name: 'Swordsmith',
  size: 1,
  tell: 'small grey-blue-tiled house with a gilt ridge, sacred rope over the door, new blades before a screen',
  // Its trade's motions are truing, polishing and sighting, in that order.
  post: [
    {...KNEELING, work: 0, seconds: 6.6},
    {...SIGHTING, work: 2, seconds: 4.4},
    {...POLISHING, work: 1, seconds: 7.8},
    {...SIGHTING, work: 2, seconds: 4.4},
  ],
  // Under the middle of the ridge: the smoke goes out at its two ends, over
  // the front and back gables (src/render/art/smoke.ts).
  smoke: [MID, RIDGE - 0.1, MID_Z],
  hearth: {
    at: FORGE,
    size: [0.48, 0.3],
    flame: 0.24,
    tongues: 12,
    sparks: 3,
  },
  parts: [
    ...house(),
    ...bare([
      // The finished blades on their stands, on a low bench before a screen,
      // beside the house.
      piece('SM_Prop_Folding_Screen_01', [1.45, 0, -0.25], -15, 0.58),
      piece('SM_Prop_Folding_Screen_01_Door_01', [1.98, 0, -0.4], 15, 0.58),
      piece('SM_Prop_Bench_03', [1.45, 0, 0.15], 0, [0.47, 1, 1]),
      piece('SM_Prop_Katana_Stand_01', [1.22, 0.47, 0.15], 0, 0.85),
      piece('SM_Prop_Katana_Stand_02', [1.7, 0.47, 0.15]),
      // The low anvil, end on to the kneeling smith, and the polishing stone
      // on its block, lengthways to it.
      piece('SM_Prop_Anvil_01', [ANVIL[0], 0.01, ANVIL[2]], 90, 1.5),
      block(
        'box',
        'cutwood',
        [STONE[0], 0, STONE[2]],
        [0.24, STONE[1] - STONE_HIGH, 0.5],
        POLISHING.face,
      ),
      piece(
        'SM_Prop_Wet_Stone_01',
        [STONE[0], STONE[1] - STONE_HIGH, STONE[2]],
        POLISHING.face,
        STONE_SCALE,
      ),
      // The quench pail, and charcoal for the forge inside.
      ...waterBucket(-1.55, 1.45, 15, 0.9),
      ...charcoalBasket(-1.65, 0.8, 0.8),
    ]),
  ],
};

export default swordsmith;
