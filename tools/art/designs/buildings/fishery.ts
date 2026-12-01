/**
 * The fishery: a small thatched hut on a plank stage, and beside it the tell,
 * the pack's pole drying rack with two rows of fish on it. It has no water
 * and no ground of its own. The game stands the stage on piles at the bank of
 * the real lake, river or sea and runs a jetty out from it, as long as the
 * shore needs (src/render/jetty.ts), made of the pieces below.
 */
import {block, flag, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The stage, in metres about the middle of the model: its width, and how
 * far it goes back (north) and forward to the jetty. */
export const STAGE = {wide: 3.4, back: 1.3, front: 0.9} as const;

/** How long one piece of the jetty's deck is, in metres. */
export const DECK_PIECE = 0.5;
const DECK_WIDE = 0.96;
const PLANK = 0.235;

/** A stretch of the jetty: two planks on two beams, its top at the floor of
 * the model and its middle at the origin, running north to south. */
export function jettyDeck(): Part[] {
  return [
    ...[-1, 1].map(side =>
      block(
        'box',
        side < 0 ? 'wood' : 'earth',
        [0, -0.07, (side * DECK_PIECE) / 4],
        [DECK_WIDE, 0.07, PLANK],
      ),
    ),
    ...[-0.36, 0.36].map(x =>
      block('box', 'mud', [x, -0.14, 0], [0.09, 0.07, DECK_PIECE + 0.02]),
    ),
  ];
}

/** One pile, a metre high: the game stretches it from the bed to a little
 * over the planks. */
export function jettyPile(): Part[] {
  return [post(0, 0, 1, 0, 0.32)];
}

/** Where the jetty's piles stand across it, and the stage's about it. */
export const JETTY_PILES = [-(DECK_WIDE / 2 - 0.02), DECK_WIDE / 2 - 0.02];
export const STAGE_PILES: readonly (readonly [number, number])[] = [
  -1, 1,
].flatMap(side =>
  [-STAGE.back + 0.12, (STAGE.front - STAGE.back) / 2, STAGE.front - 0.12].map(
    z => [side * (STAGE.wide / 2 - 0.12), z] as const,
  ),
);

/** The stage's planks, east to west, on three beams. */
function stage(): Part[] {
  const deep = STAGE.back + STAGE.front;
  const count = Math.round(deep / 0.245);
  const pitch = deep / count;
  return [
    ...Array.from({length: count}, (_, i) =>
      block(
        'box',
        i % 2 ? 'wood' : 'earth',
        [0, -0.07, -STAGE.back + (i + 0.5) * pitch],
        [STAGE.wide, 0.07, pitch - 0.01],
      ),
    ),
    ...[-1.4, 0, 1.4].map(x =>
      block(
        'box',
        'mud',
        [x, -0.14, (STAGE.front - STAGE.back) / 2],
        [0.09, 0.07, deep],
      ),
    ),
  ];
}

/** East of the hut, and running along its side. */
const RACK = {x: 1.3, z: -0.15} as const;

/**
 * One row of the catch, hung by short cords. `rail` and `front` are the
 * pack rack's rail: its height, and how far it stands east of the middle.
 */
function catchRow(
  rail: number,
  front: number,
  length: number,
  offsets: readonly number[],
): Part[] {
  return offsets.flatMap((along, i): Part[] => {
    // Just proud of the rail, so the cord still touches it.
    const x = RACK.x + front + 0.025;
    const z = RACK.z - along;
    return [
      block('box', 'straw', [x, rail - 0.11, z], [0.03, 0.13, 0.03]),
      {
        fish: i % 2 ? length * 0.92 : length,
        at: [x, rail - 0.08, z],
        turn: 90 + (i % 2 ? 10 : -10),
      },
    ];
  });
}

const fishery: BuildingRecipe = {
  key: 'fishery',
  name: 'Fishery',
  size: 1,
  tell: 'two rows of fish drying on a pole rack, on a stage at real water',
  noFooting: true,
  parts: [
    ...stage(),
    ...house({
      at: [0, 0, -0.5],
      size: [2, 1.45],
      height: 1.85,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.05,
      eaves: [0.1, 0.22],
    }),
    piece('SM_Prop_Drying_Rack_01', [RACK.x, 0, RACK.z], 90, [0.88, 1, 1]),
    // The top rail, then the lower rail on the outer side.
    ...catchRow(1.73, 0.115, 0.58, [-0.76, -0.38, 0, 0.38, 0.76]),
    ...catchRow(1.26, 0.33, 0.64, [-0.57, -0.19, 0.19, 0.57]),
    // West of the hut: a tray of fresh fish, a creel and a barrel.
    piece('SM_Prop_Basket_02', [-1.32, 0, 0.3], 0, 1.1),
    {fish: 0.5, at: [-1.52, 0.18, 0.22], turn: 100, tilt: [-90, 0]},
    {fish: 0.46, at: [-1.12, 0.2, 0.38], turn: -78, tilt: [-90, 0]},
    piece('SM_Prop_Basket_01', [-1.38, 0, -0.45]),
    piece('SM_Prop_Barrel_02', [-1.38, 0, -1.0], 0, 0.8),
    flag(1.5, 0.72, 2.6),
  ],
};

export default fishery;
