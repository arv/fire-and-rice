/**
 * Powder mill, tier III: a yard walled on three sides with the pack's
 * tile-capped earth wall, against blasts. A small powder house stands in the
 * back corner. Two foot-worked stamp hammers pound powder in stone mortars
 * out in the open, where the game camera sees them. Round them are what
 * goes in (saltpetre sacks, a tray of sulphur, charcoal bales) and what
 * comes out (a tray of fresh powder and kegs), with a fire bucket.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, RoofPart} from '../../recipes/types.ts';

/**
 * A length of the blast wall, from its west or north end. The pack's piece is
 * 2.5 m long and 2.9 m high; here it stands about 1.5 m.
 */
function wall(x: number, z: number, length: number, turn = 0): Part {
  return piece('SM_Bld_Fence_Dobei_01', [x, 0, z], turn, [
    length / 2.5,
    0.52,
    0.36,
  ]);
}

/**
 * The powder house roof, in two lengths side by side. lib/roof.ts repeats the
 * whole of MI_Roof_01 every 2 m, and the right-hand 30% of that texture is
 * planks, so a roof longer than 1.4 m gets a brown stripe across its tiles.
 */
function tiles(x: number, y: number, z: number): RoofPart[] {
  return [-0.52, 0.52].map(side => ({
    roof: 'tile',
    at: [x + side, y, z],
    size: [1.04, 1.85, 1.05],
    gable: 'MI_Wall_Planks_01',
  }));
}

/** Where the hammers pivot: south of the middle of the beam. */
const PIVOT = {y: 0.46, z: 0.6};
const HEAD_Z = 1.42;
/** The beam runs on past the pestle, so the joint shows from the front. */
const NOSE_Z = HEAD_Z + 0.17;
const TAIL_Z = -0.04;
const BEAM = 0.15;

/**
 * A stamp hammer: a beam rocking between two posts, with a pestle under its
 * head that drops into a stone mortar. Treading the north end lifts it;
 * `lift` is the height of the middle of the beam at its head.
 */
function stampHammer(x: number, lift: number): Part[] {
  // Positive tips the south end down, so a lifted head is a negative tilt.
  const angle = -Math.atan2(lift - PIVOT.y, HEAD_Z - PIVOT.z);
  const middle = (NOSE_Z + TAIL_Z) / 2;
  const height = PIVOT.y - Math.tan(angle) * (middle - PIVOT.z);
  const degrees = (angle * 180) / Math.PI;
  // A block turns about the middle of its underside.
  const below = BEAM / 2;
  const bottom = lift - 0.32;
  return [
    {
      block: 'box',
      surface: 'wood',
      at: [
        x,
        height - below * Math.cos(angle),
        middle - below * Math.sin(angle),
      ],
      tilt: [degrees, 0],
      size: [BEAM, BEAM, (NOSE_Z - TAIL_Z) / Math.cos(angle)],
    },
    // The two posts it rocks between, and the pin through all three.
    block('box', 'wood', [x - 0.14, 0, PIVOT.z], [0.1, 0.58, 0.16]),
    block('box', 'wood', [x + 0.14, 0, PIVOT.z], [0.1, 0.58, 0.16]),
    block('box', 'charred', [x, PIVOT.y - 0.04, PIVOT.z], [0.44, 0.08, 0.08]),
    // The pestle, shod with stone.
    block('drum', 'cutwood', [x, bottom + 0.1, HEAD_Z], [0.2, 0.3, 0.2]),
    block('drum', 'stone', [x, bottom, HEAD_Z], [0.23, 0.12, 0.23]),
    // The mortar, black with powder.
    block('drum', 'stone', [x, 0, HEAD_Z], [0.56, 0.4, 0.56]),
    block('drum', 'charred', [x, 0.37, HEAD_Z], [0.42, 0.05, 0.42]),
  ];
}

/** A winnowing basket with a heap drying in it. */
function tray(x: number, z: number, heap: 'charred' | 'straw'): Part[] {
  return [
    piece('SM_Prop_Winnowing_Basket_01', [x, 0, z], 12),
    block('dome', heap, [x, 0.07, z], [0.5, 0.2, 0.44], 12),
  ];
}

const powderMill: BuildingRecipe = {
  key: 'powderMill',
  name: 'Powder mill',
  size: 1,
  tell: 'stamp hammers in a tile-capped blast wall',
  parts: [
    // The blast wall: north, west and east. The south is the way in.
    wall(-1.65, -1.65, 1.65),
    wall(0, -1.65, 1.65),
    wall(-1.65, -1.65, 2.55, -90),
    wall(1.65, -1.65, 2.55, -90),
    // The powder house, on stone to keep the damp out. Its own roof is
    // swapped for the one in two lengths.
    block('box', 'stone', [-0.5, 0, -0.65], [1.8, 0.18, 1.4]),
    ...house({
      at: [-0.5, 0.18, -0.65],
      size: [1.6, 1.2],
      height: 1.85,
      front: ['slats', 'door'],
      back: ['plain'],
      left: ['plain'],
      right: ['slats'],
      rise: 1.05,
    }).filter(part => !('roof' in part)),
    ...tiles(-0.5, 1.78, -0.65),
    // The mill: one hammer lifted, the other just landed.
    ...stampHammer(0.5, 1.02),
    ...stampHammer(1.2, 0.66),
    // Charcoal in straw bales, two under one, in the dry behind the mill.
    // The bale's pivot is at its middle.
    piece('SM_Prop_StrawBag_01', [0.72, 0.26, -0.9], 3, 0.54),
    piece('SM_Prop_StrawBag_01', [1.22, 0.26, -0.86], -4, 0.54),
    piece('SM_Prop_StrawBag_01', [0.97, 0.66, -0.88], 6, 0.54),
    // Saltpetre in sacks, then sulphur and the finished powder drying.
    piece('SM_Gen_Prop_Sack_Stack_01', [-1.4, 0, 1.4], 15, 0.75),
    ...tray(-0.65, 1.55, 'straw'),
    ...tray(-0.3, 0.8, 'charred'),
    // Kegs of powder against the wall, and water in case.
    piece('SM_Prop_Barrel_02', [-1.22, 0, 0.3], 0, 0.72),
    piece('SM_Prop_Barrel_02', [-1.2, 0, 0.82], 40, 0.72),
    piece('SM_Prop_Bucket_01', [0.9, 0, -0.2], 25, 0.9),
  ],
};

export default powderMill;
