/**
 * The fishery: a small thatched hut at the back of the tile, a plank jetty
 * from near its door into the shallows, and beside it the tell, the pack's
 * pole drying rack standing at the water's edge. The rack is the biggest
 * thing in front, so it still reads zoomed out. No fish hang or lie about:
 * the catch shows only as the game's goods.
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
  tell: 'a pole drying rack at the water beside a jetty',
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
  ],
};

export default fishery;
