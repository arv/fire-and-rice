/**
 * Tier I buildings, in the order the hand-off's art budget asks for them:
 * one shared kit, and one prop that tells each building apart. A footprint
 * tile is METRES_PER_TILE across, so S is 4 m, M 8 m and L 12 m.
 */
import {withDesigns} from './designs.ts';
import {block, flag, house, logStack, palisade, piece, post} from './kit.ts';
import type {BuildingRecipe, Part} from './types.ts';

const headquarters: BuildingRecipe = {
  key: 'headquarters',
  name: 'Headquarters',
  size: 3,
  tell: 'two-storey hall, drum and banners',
  parts: [
    // The hall, on a stone footing, with an upper room under its own roof.
    block('box', 'stone', [0, 0, -2], [9, 0.35, 5.6]),
    ...house({
      at: [0, 0.35, -2],
      size: [8, 4.6],
      height: 2.7,
      front: ['window', 'door', 'window'],
      back: ['plain', 'plain', 'plain'],
      left: ['plain', 'slats'],
      right: ['slats', 'plain'],
      rise: 2.1,
      eaves: [0.7, 0.9],
    }),
    ...house({
      at: [0, 3.9, -2],
      size: [4.4, 2.6],
      height: 1.9,
      front: ['lattice', 'lattice'],
      back: ['plain', 'plain'],
      left: ['lattice'],
      right: ['lattice'],
      rise: 1.9,
      eaves: [0.6, 0.7],
    }),
    // The storehouse wing.
    ...house({
      at: [-3.9, 0, 3],
      size: [2.8, 3.2],
      height: 2.1,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.5,
      ridge: 'z',
    }),
    piece('SM_Prop_Drum_Stand_01', [3.9, 0, 2.6], -20, 1.5),
    piece('SM_Prop_Drum_01', [3.9, 0.55, 2.6], -20, 1.5),
    piece('SM_Prop_StrawBag_Pile_01', [4.2, 0, 4.7], 30, 0.9),
    piece('SM_Prop_Barrel_01', [-1.9, 0, 3.4]),
    piece('SM_Prop_Barrel_02', [-1.7, 0, 4.3]),
    ...logStack(1.6, 1.4, 1.8, 3, 0.26),
    flag(-1.9, 5.4, 4.6),
    flag(1.3, 5.4, 4.6),
  ],
};

const woodcutter: BuildingRecipe = {
  key: 'woodcutter',
  name: 'Woodcutter',
  size: 1,
  tell: 'log stack and chopping block',
  parts: [
    ...house({
      at: [-0.5, 0, -0.8],
      size: [2.2, 1.7],
      height: 1.9,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.2,
      eaves: [0.35, 0.4],
    }),
    ...logStack(-1.8, 1.15, 1.9, 4, 0.3),
    block('drum', 'wood', [1.15, 0, 0.9], [0.6, 0.5, 0.6]),
    // Bitten into the top of the block, edge down.
    {
      piece: 'SM_Gen_Wep_Axe_01',
      at: [1.47, 1.11, 0.9],
      tilt: [0, 135],
      scale: 1.3,
    },
    ...logStack(1.25, -1.7, 1.5, 2, 0.34, -90),
  ],
};

const charcoalKiln: BuildingRecipe = {
  key: 'charcoalKiln',
  name: 'Charcoal kiln',
  size: 1,
  tell: 'clay kiln mound with a chimney',
  parts: [
    block('dome', 'clay', [-0.45, 0, -0.35], [2.7, 1.9, 2.5]),
    block('drum', 'clay', [-0.75, 1.3, -0.95], [0.42, 1.5, 0.42]),
    block('drum', 'charred', [-0.75, 2.78, -0.95], [0.34, 0.1, 0.34]),
    // The firing mouth.
    block('box', 'stone', [-0.45, 0, 0.82], [0.95, 0.85, 0.34]),
    block('box', 'charred', [-0.45, 0, 0.9], [0.55, 0.6, 0.24]),
    block('dome', 'charred', [1.2, 0, 0.9], [1.2, 0.6, 1.0]),
    ...logStack(0.75, -1.35, 1.2, 3, 0.24),
    piece('SM_Prop_StrawBag_01', [-1.55, 0, 1.35], 70, 0.6),
    piece('SM_Prop_Basket_01', [0.55, 0, 1.55]),
  ],
};

const quarry: BuildingRecipe = {
  key: 'quarry',
  name: 'Quarry',
  size: 1,
  tell: 'rock face and cut blocks',
  parts: [
    {
      ...piece('SM_Env_Rock_07', [-0.7, -0.4, -1.1], 25, [0.5, 0.34, 0.34]),
      surface: 'stone',
    },
    {
      ...piece('SM_Env_Rock_06', [0.9, -0.3, -1.3], 100, [0.24, 0.22, 0.22]),
      surface: 'stone',
    },
    block('box', 'stone', [0.75, 0, 0.45], [0.7, 0.45, 0.55], 12),
    block('box', 'stone', [1.5, 0, 0.55], [0.55, 0.45, 0.55], -8),
    block('box', 'stone', [1.1, 0.45, 0.5], [0.65, 0.4, 0.5], 4),
    block('box', 'stone', [1.25, 0, 1.35], [0.6, 0.4, 0.45], 40),
    // A shelter on two posts.
    post(-1.75, 0.6, 1.7, 0, 0.35),
    post(-1.75, 1.75, 1.7, 0, 0.35),
    post(-0.35, 0.6, 1.7, 0, 0.35),
    post(-0.35, 1.75, 1.7, 0, 0.35),
    {roof: 'thatch', at: [-1.05, 1.55, 1.18], size: [1.9, 1.7, 0.7]},
    // Left with one point struck into a cut block.
    {
      piece: 'SM_Gen_Wep_Pickaxe_01',
      at: [1.03, 1.07, 1.36],
      tilt: [0, 225],
      scale: 1.4,
    },
    {
      ...piece('SM_Env_Gravel_Pile_02', [0.2, 0, 0.5], 0, 0.6),
      surface: 'stone',
    },
  ],
};

function paddyParts(): Part[] {
  const parts: Part[] = [
    block('box', 'water', [0, 0, 0], [7.2, 0.07, 7.2]),
    // Banks round the field, and one across it.
    block('box', 'earth', [0, 0, -3.75], [7.8, 0.22, 0.4]),
    block('box', 'earth', [0, 0, 3.75], [7.8, 0.22, 0.4]),
    block('box', 'earth', [-3.75, 0, 0], [0.4, 0.22, 7.8]),
    block('box', 'earth', [3.75, 0, 0], [0.4, 0.22, 7.8]),
    block('box', 'earth', [-0.2, 0, 0.1], [7.2, 0.18, 0.3]),
    // A drying hut in the north-east corner.
    post(1.5, -3.4, 1.7, 0, 0.35),
    post(3.4, -3.4, 1.7, 0, 0.35),
    post(1.5, -1.9, 1.7, 0, 0.35),
    post(3.4, -1.9, 1.7, 0, 0.35),
    block('box', 'earth', [2.45, 0, -2.65], [2.4, 0.2, 2]),
    {roof: 'thatch', at: [2.45, 1.55, -2.65], size: [2.5, 2.2, 0.9]},
    piece('SM_Prop_StrawBag_02', [2.4, 0.2, -2.7], 80, 0.7),
  ];
  for (let row = 0; row < 9; row++) {
    for (let column = 0; column < 9; column++) {
      const x = -3.1 + column * 0.78;
      const z = -3.1 + row * 0.77;
      if (x > 1.1 && z < -1.4) continue;
      if (Math.abs(z - 0.1) < 0.35) continue;
      parts.push(
        piece(
          'SM_Env_Rice_01',
          [x, 0, z],
          (row * 97 + column * 61) % 360,
          0.65,
        ),
      );
    }
  }
  return parts;
}

const ricePaddy: BuildingRecipe = {
  key: 'ricePaddy',
  name: 'Rice paddy',
  size: 2,
  tell: 'flooded field in banks',
  parts: paddyParts(),
};

const fishery: BuildingRecipe = {
  key: 'fishery',
  name: 'Fishery',
  size: 1,
  tell: 'fish drying on a rack over water',
  parts: [
    block('box', 'water', [0, 0, 1.15], [3.9, 0.05, 1.6]),
    // A plank jetty on piles.
    block('box', 'wood', [-0.9, 0.2, 0.95], [1.1, 0.12, 2]),
    post(-1.4, 1.9, 0.55, 0, 0.35),
    post(-0.4, 1.9, 0.55, 0, 0.35),
    ...house({
      at: [-0.65, 0, -0.95],
      size: [2, 1.6],
      height: 1.85,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.15,
      eaves: [0.35, 0.4],
    }),
    // The rack, hung with the day's catch.
    post(0.55, -0.2, 1.8, 0, 0.3),
    post(1.97, -0.2, 1.8, 0, 0.3),
    block('box', 'wood', [1.26, 1.7, -0.2], [1.65, 0.12, 0.12]),
    // Hung by short cords, so each forked tail shows under the beam.
    ...[0.86, 1.17, 1.48, 1.79].flatMap((x, i): Part[] => [
      block('box', 'straw', [x, 1.58, -0.14], [0.025, 0.14, 0.025]),
      {
        fish: i % 2 ? 0.74 : 0.84,
        at: [x, 1.62, -0.14],
        turn: i % 2 ? 8 : -8,
      },
    ]),
    piece('SM_Prop_Basket_02', [0.5, 0, 0.15], 0, 1.2),
    // The rest of the catch, laid on its side in the tray.
    {fish: 0.52, at: [0.26, 0.17, 0.05], turn: 100, tilt: [-90, 0]},
    {fish: 0.48, at: [0.74, 0.2, 0.26], turn: -75, tilt: [-90, 0]},
    piece('SM_Prop_Barrel_02', [1.6, 0, -1.4], 0, 0.8),
  ],
};

/** A stall: a counter under a sloping cloth on two poles. */
function stall(x: number, z: number, cloth: 'vermilion' | 'cloth'): Part[] {
  return [
    // The counter's pivot is at one corner, and the produce is modelled
    // where it lies on it, so both go in the same place.
    piece('SM_Prop_Market_Stand_01', [x - 1.25, 0.07, z - 0.4]),
    piece('SM_Prop_Market_Stand_01_Insert_01', [x - 1.25, 0.07, z - 0.4]),
    post(x - 1.2, z - 0.55, 2.2, 0, 0.25),
    post(x + 1.2, z - 0.55, 2.2, 0, 0.25),
    post(x - 1.2, z + 0.6, 1.8, 0, 0.25),
    post(x + 1.2, z + 0.6, 1.8, 0, 0.25),
    {
      block: 'box',
      surface: cloth,
      at: [x, 2, z],
      tilt: [18, 0],
      size: [2.75, 0.08, 1.6],
    },
  ];
}

const market: BuildingRecipe = {
  key: 'market',
  name: 'Market',
  size: 2,
  tell: 'cloth-roofed stalls and a parasol',
  parts: [
    ...house({
      at: [0, 0, -2.2],
      size: [5.6, 2.6],
      height: 2.2,
      front: [],
      back: ['plain', 'plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.6,
    }),
    piece('SM_Prop_StrawBag_Pile_01', [-1.5, 0, -2.4], 0, 0.8),
    piece('SM_Prop_Barrel_01', [0.7, 0, -2.5]),
    piece('SM_Prop_Barrel_02', [1.6, 0, -2.2]),
    ...stall(-2.1, 1.1, 'vermilion'),
    ...stall(1.2, 2.4, 'cloth'),
    piece('SM_Prop_Umbrella_01', [2.7, 1.25, -0.1], 0, 1.4),
    post(2.7, -0.1, 1.9, 0, 0.18),
    piece('SM_Prop_Bench_03', [2.6, 0, -0.1], 90, 0.8),
    piece('SM_Prop_Basket_01', [-3.3, 0, 2.8]),
    piece('SM_Prop_Basket_02', [-2.5, 0, 3.0], 0, 1.3),
    piece('SM_Prop_Sign_01', [-0.4, 0, 3.4]),
  ],
};

const shrine: BuildingRecipe = {
  key: 'shrine',
  name: 'Shrine',
  size: 1,
  tell: 'red torii gate',
  parts: [
    block('box', 'stone', [0, 0, -0.85], [2.6, 0.2, 2.1]),
    piece('SM_Bld_Shrine_01', [0, 0.2, -0.9], 0, 0.7),
    piece('SM_Prop_Torii_Gate_01', [0, 0, 1.4], 0, [0.62, 0.68, 0.68]),
    block('box', 'stone', [0, 0, 0.8], [0.8, 0.06, 1.7]),
    piece('SM_Prop_Lantern_Stone_01', [-1.45, 0, 0.45]),
    piece('SM_Prop_Lantern_Stone_01', [1.45, 0, 0.45]),
  ],
};

function watchtowerParts(): Part[] {
  const parts: Part[] = [];
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) parts.push(post(x, z, 5.8, 0, 0.62));
  }
  parts.push(
    // Braces, the deck and its rail.
    block('box', 'wood', [0, 1.9, 1], [2.2, 0.14, 0.14]),
    block('box', 'wood', [0, 1.9, -1], [2.2, 0.14, 0.14]),
    block('box', 'wood', [1, 1.9, 0], [0.14, 0.14, 2.2]),
    block('box', 'wood', [-1, 1.9, 0], [0.14, 0.14, 2.2]),
    block('box', 'wood', [0, 3.7, 0], [2.9, 0.2, 2.9]),
    {
      ...piece('SM_Bld_Railing_01', [-1.4, 3.9, 1.38], 0, [1.12, 0.9, 1]),
      surface: 'wood',
    },
    {
      ...piece('SM_Bld_Railing_01', [1.4, 3.9, -1.38], 180, [1.12, 0.9, 1]),
      surface: 'wood',
    },
    {
      ...piece('SM_Bld_Railing_01', [1.38, 3.9, 1.4], 90, [1.12, 0.9, 1]),
      surface: 'wood',
    },
    {
      ...piece('SM_Bld_Railing_01', [-1.38, 3.9, -1.4], -90, [1.12, 0.9, 1]),
      surface: 'wood',
    },
    {roof: 'thatch', at: [0, 5.55, 0], size: [3, 3.1, 1.25]},
    {
      piece: 'SM_Prop_Ladder_01',
      at: [0.35, 0, 1.75],
      tilt: [-9, 0],
      scale: [1, 1.3, 1],
    },
    flag(-1.6, 1.6, 3.2),
  );
  return parts;
}

const watchtower: BuildingRecipe = {
  key: 'watchtower',
  name: 'Watchtower',
  size: 1,
  tell: 'tall lookout on four posts',
  parts: watchtowerParts(),
};

function fortParts(): Part[] {
  const edge = 3.7;
  return [
    // A palisade of stakes, with the gate gap in the middle of the south.
    ...palisade([-edge, -edge], [edge, -edge], 1.5),
    ...palisade([-edge, -edge], [-edge, edge], 1.5),
    ...palisade([edge, -edge], [edge, edge], 1.5),
    ...palisade([-edge, edge], [-1.3, edge], 1.5),
    ...palisade([1.3, edge], [edge, edge], 1.5),
    // The gate.
    post(-1.15, edge, 2.8, 0, 0.8),
    post(1.15, edge, 2.8, 0, 0.8),
    block('box', 'wood', [0, 2.35, edge], [2.9, 0.24, 0.3]),
    {roof: 'thatch', at: [0, 2.65, edge], size: [3, 1.1, 0.5]},
    // The keep, high on a stone mound so it clears the walls.
    block('box', 'stone', [0, 0, -1.2], [5, 1.5, 3.8]),
    block('box', 'stone', [0, 0, -1.2], [5.5, 0.7, 4.3]),
    ...house({
      at: [0, 1.5, -1.2],
      size: [3.9, 2.8],
      height: 2.3,
      front: ['slats', 'door'],
      back: ['plain', 'plain'],
      left: ['slats'],
      right: ['slats'],
      rise: 1.8,
      eaves: [0.55, 0.65],
    }),
    {
      piece: 'SM_Bld_Stairs_02',
      at: [0.4, 0, 1.9],
      scale: [1, 1, 0.65],
      surface: 'wood',
    },
    piece('SM_Prop_Target_01', [2.5, 0, 2], -30),
    piece('SM_Prop_Barrel_01', [-2.6, 0, 2.2]),
    flag(-3.2, 3.2, 4.4),
    flag(3.2, 3.2, 4.4),
    flag(2.9, -3, 5.8),
  ];
}

const fort: BuildingRecipe = {
  key: 'fort',
  name: 'Fort',
  size: 2,
  tell: 'palisade, gate and keep on a mound',
  parts: fortParts(),
};

/** In the order the build menu and the preview show them. */
const BASE_RECIPES: readonly BuildingRecipe[] = [
  headquarters,
  woodcutter,
  charcoalKiln,
  quarry,
  ricePaddy,
  fishery,
  market,
  shrine,
  watchtower,
  fort,
];

export const BUILDING_RECIPES: readonly BuildingRecipe[] = withDesigns(
  BASE_RECIPES,
  import.meta.glob('../designs/buildings/*.ts', {eager: true}),
);
