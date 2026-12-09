/**
 * Powder mill, tier III: set apart and careful. A yard walled on three sides
 * with the pack's tile-capped earth wall, against blasts, and no fire
 * anywhere in it. A small powder house of the pack's grey-blue tiles stands in the
 * back corner. Out in the open, where the game camera sees them, a
 * foot-worked stamp hammer pounds in its stone mortar and two hand mills
 * grind; the powder dries in baskets on a bamboo rack. Round them are what
 * goes in (saltpetre sacks, charcoal) and what comes out (kegs and a crate),
 * and water everywhere: a stone basin and pails.
 *
 * Still made by our code, because the pack has nothing for them: the stamp
 * hammer and its mortar, the heaps drying in the baskets and the water in
 * the pails.
 */
import {FIRE_WORK, fromPlace} from '../../recipes/fireWork.ts';
import {bare, block, piece} from '../../recipes/kit.ts';
import {tiledHouse, waterBucket} from '../../recipes/kitCrafts.ts';
import type {BuildingRecipe, Part, WorkPlace} from '../../recipes/types.ts';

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
 * Where the miller works, in the open middle of the yard: pounding in the
 * wooden hand mortar to its east, side on to the game camera, then turning to
 * the south-west to sieve what it has pounded on to a tray.
 */
const POUNDING: WorkPlace = {x: 0.15, z: 1.3, face: 90};
const SIEVING: WorkPlace = {...POUNDING, face: 315};
const MORTAR = fromPlace(POUNDING, FIRE_WORK.mortar);
const TRAY = fromPlace(SIEVING, FIRE_WORK.tray);

/** The hand mortar: a hollowed log, black with powder inside. */
function handMortar(): Part[] {
  const [x, top, z] = MORTAR;
  return [
    block('drum', 'wood', [x, 0, z], [0.4, top - 0.1, 0.4]),
    block('drum', 'cutwood', [x, top - 0.1, z], [0.44, 0.1, 0.44]),
    block('drum', 'charred', [x, top - 0.02, z], [0.32, 0.04, 0.32]),
  ];
}

/** The tray the powder is sieved on to: a winnowing basket on a low table,
 * heaped in the middle. */
function sievingTray(): Part[] {
  const [x, top, z] = TRAY;
  const basket = 0.75;
  const table = top - 0.07 - 0.223 * basket;
  return [
    piece('SM_Prop_Table_01', [x, 0, z], SIEVING.face, [
      0.62,
      table / 0.308,
      0.42,
    ]),
    piece('SM_Prop_Winnowing_Basket_01', [x, table, z], SIEVING.face, basket),
    block(
      'dome',
      'charred',
      [x, table + 0.05, z],
      [0.32, top - table - 0.05, 0.28],
    ),
  ];
}

/** Where the hammer pivots: south of the middle of the beam. */
const PIVOT = {y: 0.46, z: 0.45};
const HEAD_Z = 1.27;
/** The beam runs on past the pestle, so the joint shows from the front. */
const NOSE_Z = HEAD_Z + 0.17;
const TAIL_Z = -0.19;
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

/**
 * The drying rack: the pack's bamboo frame, with winnowing baskets of
 * powder and sulphur laid along its top poles.
 */
function dryingRack(x: number, z: number): Part[] {
  const scale = 0.55;
  const top = 2.0 * scale;
  return [
    piece('SM_Prop_Drying_Rack_01', [x, 0, z], 0, scale),
    ...(
      [
        [-0.5, 'charred'],
        [0, 'straw'],
        [0.5, 'charred'],
      ] as const
    ).flatMap(([dx, heap]): Part[] => [
      piece('SM_Prop_Winnowing_Basket_01', [x + dx, top, z], 8, 0.75),
      block('dome', heap, [x + dx, top + 0.05, z], [0.36, 0.14, 0.32], 8),
    ]),
  ];
}

const powderMill: BuildingRecipe = {
  key: 'powderMill',
  name: 'Powder mill',
  size: 1,
  tell: 'tile-capped blast wall round a stamp hammer, hand mills and drying baskets',
  post: [
    {...POUNDING, work: 0, seconds: 9},
    {...SIEVING, work: 1, seconds: 5.2},
  ],
  parts: [
    // The blast wall: north, west and east. The south is the way in.
    wall(-1.65, -1.65, 1.65),
    wall(0, -1.65, 1.65),
    wall(-1.65, -1.65, 2.55, -90),
    wall(1.65, -1.65, 2.55, -90),
    // The powder house, its tiles grey-blue.
    ...tiledHouse(
      {
        at: [-0.7, 0, -0.85],
        size: [1.5, 1.1],
        height: 1.9,
        front: ['slats', 'door'],
        back: ['plain'],
        left: ['plain'],
        right: ['slats'],
      },
      {run: 0.95, rise: 0.85, along: 0.2, overhang: 0.45, colour: 'blue'},
    ),
    ...bare([
      // The stamp hammer, its head lifted, and the two hand mills.
      ...stampHammer(1.22, 0.95),
      piece('SM_Prop_Grinding_Stone_01', [0.45, 0, 0.45], -10),
      piece('SM_Prop_Grinding_Stone_01_Insert_01', [0.45, 0, 0.45], -10),
      piece('SM_Prop_Grinding_Stone_01', [0.3, 0, -0.2], 15),
      piece('SM_Prop_Grinding_Stone_01_Insert_01', [0.3, 0, -0.2], 15),
      // The miller's own mortar and tray, out in the middle.
      ...handMortar(),
      ...sievingTray(),
      // Saltpetre in sacks, and charcoal in a bale.
      piece('SM_Gen_Prop_Sack_Stack_01', [-0.35, 0, 0.2], 15, 0.7),
      piece('SM_Prop_StrawBag_01', [0.95, 0.26, -1.2], 90, 0.54),
      ...dryingRack(-0.95, 0.95),
      // Kegs and a crate of powder in the dry, against the north wall.
      piece('SM_Prop_Sake_Barrel_01', [0.35, 0, -1.25], 20, 0.8),
      piece('SM_Prop_Sake_Barrel_01', [0.4, 0, -0.7], -15, 0.8),
      piece('SM_Prop_Ammo_Crate_02', [1.3, 0, -0.45], -90, 0.8),
      // Water ready everywhere.
      piece('SM_Prop_Water_Basin_01', [-1.3, 0, 0.2], 90, 0.7),
      piece('SM_Prop_Water_Basin_01_Insert_01', [-1.3, 0, 0.2], 90, 0.7),
      ...waterBucket(1.4, 1.8, 30, 0.85),
      ...waterBucket(-1.3, 1.75, -10, 0.85),
    ]),
  ],
};

export default powderMill;
