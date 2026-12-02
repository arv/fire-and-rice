/**
 * Headquarters, size L (3 tiles, 12 m square), tier I thatch. It is the
 * start building: storage, settlers and soldiers, and the lord's seat.
 *
 * One great hall in the middle with a lookout room rising through its roof,
 * like the halls the first castle keeps grew from. The lookout's roof runs
 * front to back, across the hall's, so from the game camera the two roofs
 * make a cross that no other building has. It is the only symmetrical
 * building: steps up to the door, the owner's banners in pairs at the front
 * corners, and in the yard the war drum and the lord's fan standard. The
 * stores stand along both sides. (Armour on stands once stood in the yard,
 * but from every distance it looked like two soldiers on guard.)
 *
 * Metres from the middle of the footprint: x east, z south (the door side),
 * y up. The footprint runs from -6 to +6 on both axes.
 */
import {block, flag, house, piece, post} from '../../recipes/kit.ts';
import {eaveY, tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The hall's middle, north of the footprint's, to leave a yard in front. */
const HALL_Z = -1.9;
/** The hall's floor stands on posts, as a manor's does: the steps match it. */
const FLOOR = 0.5;
/** Half the hall's width and depth. */
const HALF_X = 4.2;
const HALF_Z = 2.3;

/** A storey's walls without the code roof the kit would add. */
function walls(spec: Omit<Parameters<typeof house>[0], 'rise'>): Part[] {
  return house({...spec, rise: 1}).filter(part => !('roof' in part));
}

/**
 * Where the lookout's floor is. The hall roof's slope passes about 3.95 m high
 * at the lookout's front and back walls, so they come out of the tiles with
 * no gap under them. It depends on the hall's height, rise and depth, and on
 * the lookout's depth: change them together.
 */
const LOOKOUT_FLOOR = 3.85;

/** Posts under the floor, with the dark of the crawl space behind them. */
function stilts(): Part[] {
  const parts: Part[] = [
    block(
      'box',
      'charred',
      [0, 0, HALL_Z],
      [HALF_X * 2 - 0.5, FLOOR, HALF_Z * 2 - 0.5],
    ),
  ];
  for (const x of [-HALF_X, -2.1, 0, 2.1, HALF_X]) {
    for (const z of [-HALF_Z, HALF_Z]) {
      parts.push(post(x, HALL_Z + z, FLOOR + 0.1, 0, 0.45));
    }
  }
  for (const z of [0]) {
    for (const x of [-HALF_X, HALF_X])
      parts.push(post(x, HALL_Z + z, FLOOR + 0.1, 0, 0.45));
  }
  return parts;
}

const hall: Part[] = [
  ...stilts(),
  ...walls({
    at: [0, FLOOR, HALL_Z],
    size: [HALF_X * 2, HALF_Z * 2],
    height: 3,
    front: ['window', 'door', 'window'],
    back: ['plain', 'slats', 'plain'],
    left: ['slats', 'plain'],
    right: ['plain', 'slats'],
  }),
  ...tileGable({
    at: [0, eaveY(FLOOR + 3, HALF_Z, HALF_Z + 0.35, 1.45), HALL_Z],
    length: 9.2,
    run: HALF_Z + 0.35,
    rise: 1.45,
    overhang: 0.8,
  }),
  // The veranda in front, a deck at the floor's height, and wide steps up.
  ...[-2.5, 0, 2.5].map(x =>
    piece(
      'SM_Bld_Floor_02',
      [x - 1.25, FLOOR - 0.1, HALL_Z + HALF_Z],
      0,
      [1, 1, 0.5],
    ),
  ),
  piece(
    'SM_Bld_Railing_01',
    [-HALF_X - 0.2, FLOOR, HALL_Z + HALF_Z + 1.15],
    0,
    [1.35, 1, 1],
  ),
  piece(
    'SM_Bld_Railing_01',
    [HALF_X + 0.2 - 3.4, FLOOR, HALL_Z + HALF_Z + 1.15],
    0,
    [1.35, 1, 1],
  ),
  piece('SM_Bld_Steps_02', [0, 0, HALL_Z + HALF_Z + 1.25], 0, [0.9, 1, 0.7]),
];

const lookout: Part[] = [
  ...walls({
    at: [0, LOOKOUT_FLOOR, HALL_Z],
    size: [3.8, 2.8],
    height: 2.2,
    front: ['slats', 'slats'],
    back: ['plain', 'plain'],
    left: ['slats'],
    right: ['slats'],
  }),
  ...tileGable({
    at: [0, eaveY(LOOKOUT_FLOOR + 2.2, 1.9, 2.25, 1.3), HALL_Z],
    turn: 90,
    length: 3.9,
    run: 2.25,
    rise: 1.3,
    overhang: 0.8,
  }),
];

const yard: Part[] = [
  // (The trodden earth is the ground's own: render/pathPaint.ts.)
  // The owner's banners, a pair each side, their cross-bars reaching inwards.
  ...[-5.4, 5.4].flatMap(x =>
    [4.9, 3.5].map(z => flag(x, z, 5.2, x < 0 ? 0 : 180)),
  ),
  // The war drum, down in its stand's cradle.
  piece('SM_Prop_Drum_Stand_01', [2.7, 0, 2.9], -20, 1.6),
  piece('SM_Prop_Drum_01', [2.7, 0.415, 2.9], -20, 1.6),
  // The lord's fan standard.
  piece('SM_Prop_Banner_05', [-2.3, 0, 1.8], 90),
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
