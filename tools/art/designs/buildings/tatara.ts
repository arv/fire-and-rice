/**
 * The tatara, the iron village's furnace yard: the biggest and hottest
 * workshop of the domain, set apart inside its own walls. An earthen wall
 * with a tiled coping closes the yard on the west, north and east; it is
 * open to the south, where the game camera looks in. In the middle a tall
 * smoke tower of great posts and braces stands over the clay furnace, its
 * brown-tiled hood gable to the front with a smoke cap lifted on its ridge
 * and the glow showing under it. Nothing walls the tower, so the fire is the
 * first thing seen.
 *
 * The furnace lies east to west, its long side to the front, burning along
 * its whole top, with a great treadle bellows at each end blowing in through
 * bamboo pipes. What goes in is heaped against the back wall, a mound of
 * charcoal and a bale of it to the west and black iron sand to the east; what
 * comes out lies in front, a heap of slag and a raw bloom of iron with its
 * tongs.
 *
 * Still made by our code, because the pack has nothing for them: the bellows'
 * chests, the slag and the heaped sand. The fire on the charge is the game's
 * (src/render/art/forgeFire.ts).
 */
import {FIRE_WORK, fromPlace, placeFor} from '../../recipes/fireWork.ts';
import {bare, block, flag, piece, post} from '../../recipes/kit.ts';
import {charcoal, charcoalBasket} from '../../recipes/kitCrafts.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part, WorkPlace} from '../../recipes/types.ts';

/** The furnace: its middle north to south, size and the top of its charge. */
const FURNACE_Z = 0.3;
const FURNACE_SCALE = 1.35;
const CHARGE = 1.05 * FURNACE_SCALE;
/** Each bellows' middle, east or west. */
const BELLOWS_X = 2.5;
/** The top of the treadle's planks. */
const TREADLE = 0.74;

/**
 * Where the smelter works. In front of the furnace, west of its middle so
 * that the fire shows past it, shovelling the charge on to the top from the
 * heap at its right hand; and up on the west bellows, a foot each side of
 * the log its board rocks on, turned to the fire.
 */
const CHARGING: WorkPlace = placeFor(
  [-0.9, FURNACE_Z],
  180,
  FIRE_WORK.furnaceTop,
);
const HEAP = fromPlace(CHARGING, FIRE_WORK.furnaceHeap);
const TREADING: WorkPlace = {
  x: -BELLOWS_X,
  z: FURNACE_Z,
  face: 90,
  up: TREADLE,
};

/** The tower: its posts east and west of the middle and north and south of
 * the furnace, their height, and its hood's reach and rise. */
const TOWER_X = 1.85;
const TOWER_Z = 1.25;
const TOWER_TOP = 6.6;
const HOOD_RUN = TOWER_X + 0.4;
const HOOD_RISE = 2.4;
const HOOD_EAVE = eaveY(TOWER_TOP, TOWER_X, HOOD_RUN, HOOD_RISE);
/** The smoke cap on the hood's ridge, and how high it is lifted. */
const CAP_BASE = HOOD_EAVE + HOOD_RISE - 0.15;
const CAP_LIFT = 0.9;

/** The yard's wall: how far out it runs from the middle. */
const WALL_AT = 3.6;
/** The pack's earthen wall, lowered to a man's height and a little thinner,
 * its white plaster and dark coping warmed to clay and brown. */
const WALL_SCALE = [0.96, 0.72, 0.6] as const;
const WALL_TINT = [2.0, 1.4, 1.0] as const;

/** One straight run of the earthen wall, `count` lengths from `from`. */
function earthWall(
  from: readonly [number, number],
  turn: number,
  count: number,
): Part[] {
  const r = (turn * Math.PI) / 180;
  const step = 2.52 * WALL_SCALE[0];
  const parts: Part[] = [];
  for (let i = 0; i < count; i++) {
    parts.push({
      piece: 'SM_Bld_Fence_Dobei_01',
      at: [
        from[0] + Math.cos(r) * step * i,
        0,
        from[1] - Math.sin(r) * step * i,
      ],
      turn,
      scale: WALL_SCALE,
      tint: WALL_TINT,
    });
  }
  return parts;
}

/** The wall round the yard's back and sides. */
function yardWall(): Part[] {
  return [
    ...earthWall([WALL_AT, -WALL_AT], 180, 3),
    ...earthWall([-WALL_AT, -WALL_AT], -90, 3),
    ...earthWall([WALL_AT, -WALL_AT + 3 * 2.52 * WALL_SCALE[0]], 90, 3),
  ];
}

/** The smoke tower: four great posts braced on their sides, a hood of the
 * pack's tiles with timber gables, and the smoke cap lifted on its ridge. */
function tower(): Part[] {
  const parts: Part[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(
        post(sx * TOWER_X, FURNACE_Z + sz * TOWER_Z, TOWER_TOP + 0.1, 0, 0.6),
      );
    }
    // Braces along each side, low and under the hood.
    for (const y of [2.6, TOWER_TOP - 0.5]) {
      parts.push({
        piece: 'SM_Gen_Bld_Beam_01',
        at: [sx * TOWER_X, y, FURNACE_Z - TOWER_Z - 0.2],
        scale: [1.1, 1.1, (TOWER_Z * 2 + 0.4) / 5],
      });
    }
  }
  for (const sz of [-1, 1]) {
    // Tie beams across the front and back, high under the hood.
    parts.push({
      piece: 'SM_Gen_Bld_Beam_01',
      at: [-TOWER_X - 0.2, TOWER_TOP - 0.5, FURNACE_Z + sz * TOWER_Z],
      turn: 90,
      scale: [1.1, 1.1, (TOWER_X * 2 + 0.4) / 5],
    });
  }
  parts.push(
    ...timberGables(
      tileGable({
        at: [0, HOOD_EAVE, FURNACE_Z],
        turn: 90,
        length: TOWER_Z * 2 + 1.0,
        run: HOOD_RUN,
        rise: HOOD_RISE,
        overhang: 0.6,
        colour: 'red',
      }),
    ),
    ...smokeCap(),
  );
  return parts;
}

/** The roof kit closes a gable in plaster; the tower's are timber. */
function timberGables(parts: Part[]): Part[] {
  return parts.map(part =>
    'piece' in part && part.piece === 'SM_Bld_Roof_End_02_Alt_01'
      ? {...part, piece: 'SM_Bld_Roof_End_02'}
      : part,
  );
}

/** The smoke's way out: a short roof lifted on posts over the hood's ridge,
 * dark with soot in the gap under it. */
function smokeCap(): Part[] {
  const parts: Part[] = [
    block(
      'box',
      'charred',
      [0, CAP_BASE, FURNACE_Z],
      [0.8, CAP_LIFT, TOWER_Z * 2 - 0.6],
    ),
    ...timberGables(
      tileGable({
        at: [0, CAP_BASE + CAP_LIFT, FURNACE_Z],
        turn: 90,
        length: TOWER_Z * 2 - 0.1,
        run: 0.9,
        rise: 0.8,
        overhang: 0.4,
        colour: 'red',
      }),
    ),
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(
        post(
          sx * 0.45,
          FURNACE_Z + sz * (TOWER_Z - 0.35),
          CAP_LIFT + 0.1,
          CAP_BASE,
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
    // The charge of charcoal on top; the game draws its fire.
    block('box', 'charred', [0, CHARGE - 0.08, FURNACE_Z], [2.4, 0.08, 0.7]),
  ];
}

/** A great treadle bellows at one end of the furnace: a long chest, the
 * board the crew rocks on it, and its blast pipes. */
function bellows(side: 1 | -1): Part[] {
  const x = side * BELLOWS_X;
  const parts: Part[] = [
    block('box', 'wood', [x, 0, FURNACE_Z], [0.95, 0.55, 1.9]),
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
        [x + across, TREADLE - 0.06, FURNACE_Z],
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

const tatara: BuildingRecipe = {
  key: 'tatara',
  name: 'Tatara furnace',
  size: 2,
  tell: 'walled furnace yard with a tall brown-tiled smoke tower over the burning furnace',
  post: [
    {...CHARGING, work: 0, seconds: 9.6},
    {...TREADING, work: 1, seconds: 9},
  ],
  // In the smoke cap's gap, over the hood's ridge: the smoke goes out at
  // the cap's two open gable ends, front and back (src/render/art/smoke.ts).
  smoke: [0, CAP_BASE + 0.35, FURNACE_Z],
  hearth: {
    at: [0, CHARGE, FURNACE_Z],
    size: [2.3, 0.62],
    flame: 1.15,
    tongues: 40,
    sparks: 6,
  },
  parts: [
    ...yardWall(),
    // The owner's banner, just inside the wall's east end: the west is the
    // bellows the smelter treads, which it would hide.
    flag(2.85, 3.3, 3.4),
    ...tower(),
    ...bare([
      ...furnace(),
      ...bellows(1),
      ...bellows(-1),

      // What goes in, against the back wall: a mound of charcoal and a
      // bale to the west, iron sand heaped black to the east.
      charcoal([-2.55, 0, -2.45], [1.6, 1.5, 1.3], 15),
      piece('SM_Prop_StrawBag_01', [-2.75, 0.05, -1.1], 0, 0.8),
      block('point', 'charred', [2.4, 0, -2.4], [1.7, 1.15, 1.5]),
      block('point', 'charred', [1.3, 0, -2.6], [1.1, 0.7, 1.0]),

      // The charge to hand at the furnace's foot: charcoal and iron sand.
      block(
        'point',
        'charred',
        [HEAP[0], 0, HEAP[2]],
        [0.8, HEAP[1], 0.62],
        20,
      ),
      charcoal([HEAP[0] + 0.3, 0, HEAP[2] + 0.12], [0.4, 0.8, 0.4], 50),

      // What comes out, in front: slag raked from the furnace, and the raw
      // bloom of iron with the tongs that drew it.
      charcoal([-1.75, 0, 2.3], [0.9, 0.5, 0.7], 20),
      {
        ...piece('SM_Env_Rock_Small_10', [-0.1, 0, 2.05], 30, [1.2, 1.9, 1.2]),
        tint: [1.6, 0.7, 0.45],
      },
      piece('SM_Prop_Tool_Tongs_01', [0.6, 0.02, 2.25], 70),
      ...charcoalBasket(2.55, 2.7, 1.0),
    ]),
  ],
};

export default tatara;
