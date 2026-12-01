/**
 * The fishery: a small thatched hut at the back of the tile, and beside the
 * way from its door the tell, the pack's pole drying rack with two rows of
 * fish on it. The hut has no water of its own. The game turns it to the real
 * lake, river or sea and runs a jetty out from the door over it, as long as
 * the shore needs (src/render/jetty.ts), made of the pieces below.
 */
import {block, house, piece, post} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** How long one piece of the jetty's deck is, in metres. */
export const DECK_PIECE = 0.5;
const DECK_WIDE = 0.96;

/** A stretch of the jetty: two planks on two beams, its top at the floor of
 * the model and its middle at the origin, running north to south. */
export function jettyDeck(): Part[] {
  return [
    ...[-1, 1].map(side =>
      block(
        'box',
        side < 0 ? 'wood' : 'earth',
        [0, -0.07, (side * DECK_PIECE) / 4],
        [DECK_WIDE, 0.07, 0.235],
      ),
    ),
    ...[-0.36, 0.36].map(x =>
      block('box', 'mud', [x, -0.14, 0], [0.09, 0.07, DECK_PIECE + 0.02]),
    ),
  ];
}

/** A pair of the jetty's piles, a metre high: the game stretches them from
 * the bed to a little over the planks. */
export function jettyPiles(): Part[] {
  const out = DECK_WIDE / 2 - 0.02;
  return [-out, out].map(x => post(x, 0, 1, 0, 0.32));
}

/** East of the way from the door, and running along it. */
const RACK = {x: 1.2, z: 0.75} as const;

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
  tell: 'two rows of fish drying on a pole rack, and a jetty on real water',
  parts: [
    ...house({
      at: [0, 0, -1.05],
      size: [2, 1.45],
      height: 1.85,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.05,
      eaves: [0.15, 0.22],
    }),
    piece('SM_Prop_Drying_Rack_01', [RACK.x, 0, RACK.z], 90, [0.88, 1, 1]),
    // The top rail, then the lower rail on the outer side.
    ...catchRow(1.73, 0.115, 0.58, [-0.76, -0.38, 0, 0.38, 0.76]),
    ...catchRow(1.26, 0.33, 0.64, [-0.57, -0.19, 0.19, 0.57]),
    // West of the way: a tray of fresh fish, a creel and a barrel.
    piece('SM_Prop_Basket_02', [-1.2, 0, 0.55], 0, 1.4),
    {fish: 0.56, at: [-1.5, 0.22, 0.44], turn: 100, tilt: [-90, 0]},
    {fish: 0.52, at: [-0.91, 0.24, 0.63], turn: -78, tilt: [-90, 0]},
    {fish: 0.48, at: [-1.41, 0.23, 0.72], turn: 82, tilt: [-90, 0]},
    piece('SM_Prop_Basket_01', [-1.5, 0, -0.25]),
    piece('SM_Prop_Barrel_02', [-1.5, 0, -1.45], 0, 0.8),
  ],
};

export default fishery;
