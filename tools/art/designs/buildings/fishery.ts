/**
 * The fishery: a small thatched hut on a plank stage, and beside it the tell,
 * the pack's pole drying rack with two rows of fish on it. It has no water
 * and no ground of its own. The game stands the stage on piles at the bank of
 * the real lake, river or sea and runs a jetty out from it, as long as the
 * shore needs (src/render/jetty.ts), made of the pieces below.
 *
 * About the hut: a rail on the west edge of the stage with a net drying over
 * it, a creel, a tray of the catch and a bucket, a coil of rope, and a tall
 * pole with the lamp that is lit for the night fishing, which gives the
 * fishery its outline from the game camera.
 *
 * From the pack: the hut's walls, the rack, rail, pole, lamp, baskets, bucket
 * and rope. Made by our code: the thatch (tier I keeps it), the stage and the
 * jetty (approved as they are), the fish (lib/fish.ts; the pack's do not read
 * as fish) and the net, which the pack does not have.
 */
import {bare, block, flag, house, piece, post} from '../../recipes/kit.ts';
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

/** A net hung over the rail to dry: its cords as a coarse mesh, falling
 * from the rail's top to the planks on the hut's side, with floats along its
 * foot. The rail runs north to south at `x`, from `z0` to `z1`. */
function dryingNet(x: number, z0: number, z1: number): Part[] {
  const top = 0.95;
  const fall = 0.42;
  const slope = (Math.atan2(fall, top) * 180) / Math.PI;
  const long = Math.hypot(fall, top);
  const parts: Part[] = [];
  // Cords running down the drape.
  for (let i = 0; i <= 10; i++) {
    const z = z0 + ((z1 - z0) * i) / 10;
    parts.push({
      ...block('box', 'charred', [x + fall, 0, z], [0.035, long, 0.035]),
      tilt: [0, slope],
    });
  }
  // Cords along it, and the floats on its foot.
  for (let k = 0; k <= 6; k++) {
    const t = k / 6;
    parts.push(
      block(
        'box',
        'charred',
        [x + fall * t, top * (1 - t) - 0.012, (z0 + z1) / 2],
        [0.035, 0.035, Math.abs(z1 - z0)],
      ),
    );
  }
  for (let i = 0; i < 4; i++) {
    const z = z0 + ((z1 - z0) * (i + 0.5)) / 4;
    parts.push(
      block('drum', 'cutwood', [x + fall + 0.02, 0, z], [0.11, 0.08, 0.11]),
    );
  }
  return parts;
}

/** The night-fishing lamp: the pack's lantern hung from an arm on a tall
 * pole at the front corner of the stage. */
function lampPole(x: number, z: number): Part[] {
  const high = 3.1;
  return [
    piece('SM_Prop_Pole_01', [x, 0, z], 0, [1.6, high / 5.15, 1.6]),
    block('box', 'wood', [x + 0.25, high - 0.25, z], [0.6, 0.06, 0.06]),
    block('box', 'straw', [x + 0.5, high - 0.29, z], [0.02, 0.06, 0.02]),
    piece('SM_Prop_Lantern_Wall_01', [x + 0.5, high - 0.3, z], 0, 1.1),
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
      left: ['slats'],
      right: ['plain'],
      rise: 1.05,
      eaves: [0.1, 0.22],
    }),
    ...bare([
      piece('SM_Prop_Drying_Rack_01', [RACK.x, 0, RACK.z], 90, [0.88, 1, 1]),
      // The top rail, then the lower rail on the outer side.
      ...catchRow(1.73, 0.115, 0.58, [-0.76, -0.38, 0, 0.38, 0.76]),
      ...catchRow(1.26, 0.33, 0.64, [-0.57, -0.19, 0.19, 0.57]),
      // West of the hut: the rail with the net over it, a tray of fresh fish,
      // a creel and a bucket.
      piece('SM_Bld_Fence_01', [-1.62, 0, -0.1], 90, [0.45, 1.05, 1]),
      ...dryingNet(-1.62, -0.2, -1.2),
      piece('SM_Prop_Basket_02', [-1.0, 0, 0.55], 0, 1.1),
      {fish: 0.5, at: [-1.2, 0.18, 0.47], turn: 100, tilt: [-90, 0]},
      {fish: 0.46, at: [-0.8, 0.2, 0.63], turn: -78, tilt: [-90, 0]},
      piece('SM_Prop_Basket_04', [-1.45, 0, 0.35], 20, 0.9),
      piece('SM_Prop_Bucket_02', [-0.55, 0, 0.72], 0, 0.85),
    ]),
    ...lampPole(-1.58, 0.78),
    // East, by the jetty: the rope the boats tie up with.
    piece('SM_Gen_Prop_Rope_02', [0.82, 0, 0.6], 30, 0.28),
    flag(1.5, 0.72, 2.6),
  ],
};

export default fishery;
