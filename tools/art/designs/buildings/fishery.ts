/**
 * The fishery: a small thatched hut at the back of the tile, a plank jetty
 * from near its door into the shallows, and beside it the tell, the pack's
 * pole drying rack standing at the water's edge with two rows of fish on it.
 * The rack is the biggest thing in front, so it still reads zoomed out.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
import type {
  BlockPart,
  BuildingRecipe,
  Part,
  PiecePart,
  Surface,
} from '../../recipes/types.ts';

/**
 * The water's outline: a straight edge to the south, where the next tile's
 * water meets it, and rounded bays toward the land. `north` moves the whole
 * shape, to lay a strip of wet mud along the shore.
 */
function pool(surface: Surface, high: number, north = 0): BlockPart[] {
  // The tops differ by a hair: enough not to flicker, too little to show.
  return [
    block('box', surface, [0, 0, 1.28 - north], [3.96, high, 1.38]),
    block('drum', surface, [-1.2, 0, 0.68 - north], [1.5, high + 3e-4, 0.8]),
    block('drum', surface, [-0.05, 0, 0.63 - north], [1.7, high + 6e-4, 0.6]),
    block('drum', surface, [0.93, 0, 0.55 - north], [2.05, high + 9e-4, 1.1]),
  ];
}

const JETTY_X = -1.15;

/** Planks across two rows of piles, resting on a sill at the land end. */
function jetty(): Part[] {
  const planks = Array.from({length: 8}, (_, i) =>
    block(
      'box',
      i % 2 ? 'wood' : 'earth',
      [JETTY_X, 0.14, -0.12 + i * 0.26],
      [0.95, 0.07, 0.235],
    ),
  );
  return [
    ...planks,
    block('box', 'mud', [JETTY_X, 0, -0.12], [0.85, 0.14, 0.2]),
    // The beams that carry the planks from the sill to the last piles.
    ...[-0.36, 0.36].map(dx =>
      block('box', 'mud', [JETTY_X + dx, 0.07, 0.8], [0.09, 0.07, 1.95]),
    ),
    ...[0.62, 1.74].flatMap(z =>
      [-0.45, 0.45].map(dx => post(JETTY_X + dx, z, 0.46, 0, 0.32)),
    ),
  ];
}

const RACK = {x: 0.7, z: 0.68} as const;

/**
 * One row of the catch, hung by short cords. `rail` and `front` are the
 * pack rack's rail: its height, and how far it stands south of the middle.
 */
function catchRow(
  rail: number,
  front: number,
  length: number,
  offsets: readonly number[],
): Part[] {
  return offsets.flatMap((dx, i): Part[] => {
    const x = RACK.x + dx;
    // Just proud of the rail, so the cord still touches it.
    const z = RACK.z + front + 0.025;
    return [
      block('box', 'straw', [x, rail - 0.11, z], [0.03, 0.13, 0.03]),
      {
        fish: i % 2 ? length * 0.92 : length,
        at: [x, rail - 0.08, z],
        turn: i % 2 ? 10 : -10,
      },
    ];
  });
}

function pebbles(
  which: 1 | 2 | 3,
  x: number,
  z: number,
  turn: number,
): PiecePart {
  return {
    ...piece(`SM_Gen_Env_Rock_Pebbles_0${which}`, [x, 0, z], turn, 0.55),
    // The export left the pack's rocks nearly black.
    surface: 'stone',
  };
}

const fishery: BuildingRecipe = {
  key: 'fishery',
  name: 'Fishery',
  size: 1,
  tell: 'two rows of fish drying on a pole rack at the water',
  parts: [
    ...pool('mud', 0.024, 0.11),
    ...pool('water', 0.04),
    pebbles(1, -1.75, 0.08, 20),
    pebbles(3, -0.2, 0.1, 130),
    pebbles(2, 1.68, -0.1, 260),
    ...jetty(),
    ...house({
      // As far west as the ridge beam allows inside the tile.
      at: [-0.8, 0, -1.05],
      size: [2, 1.45],
      height: 1.85,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.05,
      eaves: [0.15, 0.22],
    }),
    // Narrowed a little to fit beside the jetty.
    piece('SM_Prop_Drying_Rack_01', [RACK.x, 0, RACK.z], 0, [0.88, 1, 1]),
    // The top rail, then the lower rail on the water side.
    ...catchRow(1.73, 0.115, 0.58, [-0.76, -0.38, 0, 0.38, 0.76]),
    ...catchRow(1.26, 0.33, 0.64, [-0.57, -0.19, 0.19, 0.57]),
    // Behind the rack: a tray of fresh fish, a creel and a barrel.
    piece('SM_Prop_Basket_02', [0.95, 0, -0.75], 0, 1.4),
    {fish: 0.56, at: [0.65, 0.22, -0.86], turn: 100, tilt: [-90, 0]},
    {fish: 0.52, at: [1.24, 0.24, -0.67], turn: -78, tilt: [-90, 0]},
    {fish: 0.48, at: [0.74, 0.23, -0.58], turn: 82, tilt: [-90, 0]},
    piece('SM_Prop_Basket_01', [0.75, 0, -1.55]),
    piece('SM_Prop_Barrel_02', [1.55, 0, -1.45], 0, 0.8),
  ],
};

export default fishery;
