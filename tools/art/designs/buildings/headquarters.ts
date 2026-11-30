/**
 * Headquarters, size L (3 tiles, 12 m square), tier I thatch. It is the
 * start building: storage, settlers and soldiers.
 *
 * The old design stacked a room on the hall's roof, so its walls sank into
 * the thatch. Here the second storey is a tower that stands on its own stone
 * footing beside the hall, with a timber floor laid across the top of its
 * walls. The hall is one storey; the tower is the tell, read from the game
 * camera as a tall thatched tower over a long hall, with blue banners and a
 * drum at the door.
 *
 * Metres from the middle of the footprint: x east, z south (the door side),
 * y up. The footprint runs from -6 to +6 on both axes.
 */
import {block, flag, house, logStack, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

// The hall: one storey, on a stone footing, roof ridge running east to west.
const HALL = [-1.6, -1.6] as const;
const HALL_SIZE = [7.6, 4.4] as const;

// The tower: stands on its own footing at the back, east of the hall.
const TOWER = [4.4, -2.6] as const;
const TOWER_LOWER_HEIGHT = 2.6;
const TOWER_FLOOR_Y = 3.05;

const hall: Part[] = [
  block('box', 'stone', [HALL[0], 0, HALL[1]], [8.0, 0.35, 4.8]),
  ...house({
    at: [HALL[0], 0.35, HALL[1]],
    size: [HALL_SIZE[0], HALL_SIZE[1]],
    height: 2.8,
    front: ['window', 'door', 'window'],
    back: ['plain', 'plain', 'plain'],
    left: ['plain', 'slats'],
    right: ['slats', 'plain'],
    rise: 2.0,
    eaves: [0.5, 0.7],
  }),
];

// The tower's ground storey: walls and corner posts only. The house() kit
// always adds a roof, so its roof part is dropped and the floor slab below
// takes its place as the top of this storey.
const towerGround: Part[] = house({
  at: [TOWER[0], 0.35, TOWER[1]],
  size: [2.8, 2.8],
  height: TOWER_LOWER_HEIGHT,
  front: ['plain'],
  back: ['plain'],
  left: ['plain'],
  right: ['lattice'],
  rise: 1,
}).filter(part => !('roof' in part));

const tower: Part[] = [
  block('box', 'stone', [TOWER[0], 0, TOWER[1]], [3.2, 0.35, 3.2]),
  ...towerGround,
  // The timber floor, resting on the walls below.
  block('box', 'cutwood', [TOWER[0], TOWER_FLOOR_Y, TOWER[1]], [3.4, 0.3, 3.4]),
  // The upper room, with its own thatch roof.
  ...house({
    at: [TOWER[0], TOWER_FLOOR_Y + 0.15, TOWER[1]],
    size: [2.4, 2.4],
    height: 2.2,
    front: ['lattice', 'lattice'],
    back: ['plain', 'plain'],
    left: ['lattice'],
    right: ['lattice'],
    rise: 1.8,
    eaves: [0.4, 0.5],
  }),
];

// The storehouse wing, on the hall's west front.
const storehouse: Part[] = house({
  at: [-4.2, 0, 3.4],
  size: [2.6, 2.8],
  height: 2.1,
  front: ['door'],
  back: ['plain'],
  left: ['plain'],
  right: ['plain'],
  rise: 1.5,
  ridge: 'z',
});

const headquarters: BuildingRecipe = {
  key: 'headquarters',
  name: 'Headquarters',
  size: 3,
  tell: 'hall with a two-storey tower, drum and banners',
  parts: [
    ...hall,
    ...tower,
    ...storehouse,
    // The drum on its stand, by the door.
    piece('SM_Prop_Drum_Stand_01', [3.4, 0, 2.4], -20, 1.5),
    piece('SM_Prop_Drum_01', [3.4, 0.55, 2.4], -20, 1.5),
    piece('SM_Prop_StrawBag_Pile_01', [4.2, 0, 4.7], 30, 0.9),
    piece('SM_Prop_Barrel_01', [-2.3, 0, 3.5]),
    piece('SM_Prop_Barrel_02', [-2.1, 0, 4.4]),
    ...logStack(0.4, 2.7, 2.4, 3, 0.26),
    flag(-1.9, 4.6, 4.6),
    flag(1.3, 4.6, 4.6),
  ],
};

export default headquarters;
