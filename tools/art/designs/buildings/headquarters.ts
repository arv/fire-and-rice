/**
 * Headquarters, size L (3 tiles, 12 m square), tier I thatch. It is the
 * start building: storage, settlers and soldiers, and the lord's seat.
 *
 * One great hall in the middle with a lookout room rising through its roof,
 * like the halls the first castle keeps grew from. The lookout's roof runs
 * front to back, across the hall's, so from the game camera the two roofs
 * make a cross that no other building has. It is the only symmetrical
 * building: steps up to the door, the owner's banners in pairs at the front
 * corners, and in the yard the war drum, armour on its stands and the lord's
 * fan standard. The stores stand along both sides.
 *
 * Metres from the middle of the footprint: x east, z south (the door side),
 * y up. The footprint runs from -6 to +6 on both axes.
 */
import {block, flag, house, piece} from '../../recipes/kit.ts';
import type {
  BuildingRecipe,
  Part,
  RoofKind,
  Vec3,
} from '../../recipes/types.ts';

/** The hall's middle, north of the footprint's, to leave a yard in front. */
const HALL_Z = -1.9;
const FOOTING = 0.5;

/**
 * Where the lookout's floor is. The great roof's thatch passes just above
 * this at the lookout's front and back walls (4.25 m), so the walls come out
 * of the straw with no gap under them. It depends on the hall's height, rise,
 * depth and eaves, and on the lookout's depth: change them together.
 */
const LOOKOUT_FLOOR = 4.2;

const ROOF: RoofKind = 'thatch';

const hall: Part[] = [
  block('box', 'stone', [0, 0, HALL_Z], [9.2, FOOTING, 5.2]),
  ...house({
    at: [0, FOOTING, HALL_Z],
    size: [8.4, 4.6],
    height: 2.7,
    front: ['slats', 'door', 'slats'],
    back: ['plain', 'plain', 'plain'],
    left: ['plain', 'slats'],
    right: ['slats', 'plain'],
    roof: ROOF,
    rise: 1.5,
    eaves: [0.75, 0.8],
  }),
  // Wide steps up to the door.
  piece('SM_Bld_Steps_02', [0, 0, HALL_Z + 2.6]),
];

const lookout: Part[] = house({
  at: [0, LOOKOUT_FLOOR, HALL_Z],
  size: [3.8, 2.8],
  height: 2,
  front: ['slats', 'slats'],
  back: ['plain', 'plain'],
  left: ['slats'],
  right: ['slats'],
  roof: ROOF,
  rise: 1.6,
  eaves: [0.55, 0.55],
  ridge: 'z',
});

/** A suit of armour on its stand. The two pieces share a pivot. */
function armour(kind: '01' | '02', at: Vec3, turn: number): Part[] {
  const stand = `SM_Prop_Armor_Stand_${kind}`;
  return [
    piece(stand, at, turn, 1.1),
    piece(`${stand}_Insert_01`, at, turn, 1.1),
  ];
}

const yard: Part[] = [
  // Trodden earth.
  block('box', 'earth', [0, 0, 3.25], [11.6, 0.03, 5.1]),
  // The owner's banners, in pairs. A banner hangs east of its pole, so the
  // poles are not quite mirrored.
  ...[-5.6, -4.6, 3.9, 4.9].map(x => flag(x, 4.9, 5.2)),
  // The war drum.
  piece('SM_Prop_Drum_Stand_01', [2.7, 0, 2.9], -20, 1.6),
  piece('SM_Prop_Drum_01', [2.7, 0.58, 2.9], -20, 1.6),
  // The lord's fan standard, and armour ready for new soldiers.
  piece('SM_Prop_Banner_05', [-2.3, 0, 1.8], 90),
  ...armour('01', [-2.2, 0, 3.3], 15),
  ...armour('02', [-3.5, 0, 3.0], 20),
];

/** Rice and barrels along both sides of the hall. */
const stores: Part[] = [
  piece('SM_Prop_StrawBag_Pile_01', [5.3, 0, -0.5], 90, 0.8),
  piece('SM_Prop_StrawBag_Pile_01', [5.3, 0, -2.3], 90, 0.8),
  piece('SM_Prop_StrawBag_Pile_01', [-5.3, 0, -3.2], 90, 0.8),
  piece('SM_Prop_Barrel_01', [-5.25, 0, -1.6]),
  piece('SM_Prop_Barrel_02', [-5.3, 0, -0.7]),
  piece('SM_Prop_Barrel_01', [-5.2, 0, 0.2]),
];

const headquarters: BuildingRecipe = {
  key: 'headquarters',
  name: 'Headquarters',
  size: 3,
  tell: 'great hall with a cross-roofed lookout, banners and war drum',
  parts: [...hall, ...lookout, ...yard, ...stores],
};

export default headquarters;
