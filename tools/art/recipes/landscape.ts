/**
 * The landscape's pieces: what stands on a resource tile, and the small
 * things scattered over the ground between. Plain data, like the other
 * recipes: piece names, sizes and colours, no geometry. Lengths are metres.
 *
 * Trees, shrubs and ferns are not here: they are painted by code
 * (src/render/art/paintedTrees.ts). Of the pack's, the Samurai trees run to
 * 15,000 triangles and lost their colour in the export, and Erik found the
 * low-poly ones made too thin a wood. Its rocks came out nearly black, so
 * each takes a plain colour here.
 */

export interface LandscapePiece {
  piece: string;
  /** How much the pack's size is scaled by: one number, or x, y and z. */
  scale: number | readonly [number, number, number];
  /** Where it stands, from the middle of the tile. */
  at?: readonly [number, number, number];
  turn?: number;
  /** A plain faceted colour in place of the piece's own materials. */
  colour?: number;
}

/** A patch of colour lying on the ground, ragged round the edge. */
export interface GroundPatch {
  patch: number;
  radius: number;
  /** How far over the ground, so that patches lie one on another. */
  lift: number;
  at?: readonly [number, number];
  /** Picks the ragged edge. */
  seed: number;
}

/** A low heap, as of sand. */
export interface Mound {
  mound: number;
  radius: number;
  height: number;
  at: readonly [number, number];
}

export type LandscapePart = LandscapePiece | GroundPatch | Mound;

export interface LandscapeRecipe {
  key: string;
  parts: readonly LandscapePart[];
  /** Whether it casts a shadow. The small growth does not. */
  shadow: boolean;
}

function small<K extends string>(
  key: K,
  piece: string,
  scale: number,
  colour?: number,
): LandscapeRecipe & {key: K} {
  const part: LandscapePiece = {piece, scale};
  if (colour !== undefined) part.colour = colour;
  return {key, parts: [part], shadow: false};
}

export const STUMPS: readonly LandscapeRecipe[] = [
  {
    key: 'stump',
    shadow: true,
    parts: [{piece: 'SM_Gen_Env_Stump_03', scale: 0.75}],
  },
];

const STONE = 0x9d9b91;
const STONE_DARK = 0x7f7e77;
const STONE_PALE = 0xaeaba0;

/** Rock to quarry: pale, and no taller than a person's chest. */
export const ROCKS: readonly LandscapeRecipe[] = [
  {
    key: 'rock1',
    shadow: true,
    parts: [
      {
        piece: 'SM_Gen_Env_Rock_06',
        scale: 0.46,
        at: [-0.3, -0.08, -0.15],
        colour: STONE,
      },
      {
        piece: 'SM_Gen_Env_Rock_03',
        scale: 0.6,
        at: [0.75, -0.05, 0.25],
        turn: 40,
        colour: STONE_PALE,
      },
      {
        piece: 'SM_Gen_Env_Rock_01',
        scale: 0.28,
        at: [-0.1, -0.03, 0.8],
        turn: 100,
        colour: STONE_DARK,
      },
    ],
  },
  {
    key: 'rock2',
    shadow: true,
    parts: [
      {
        piece: 'SM_Gen_Env_Rock_04',
        scale: 0.45,
        at: [0.2, -0.08, -0.2],
        colour: STONE_PALE,
      },
      {
        piece: 'SM_Gen_Env_Rock_02',
        scale: 0.42,
        at: [-0.75, -0.06, 0.3],
        turn: 70,
        colour: STONE,
      },
      {
        piece: 'SM_Gen_Env_Rock_03',
        scale: 0.38,
        at: [0.5, -0.03, 0.65],
        turn: 200,
        colour: STONE_DARK,
      },
    ],
  },
];

/** A vent: a bright crust of sulfur round a dark mouth, in a ring of
 * scorched earth that sets it off from dry grass, and yellowed stones. */
const sulfur: LandscapeRecipe = {
  key: 'sulfur',
  shadow: true,
  parts: [
    {patch: 0x4d4430, radius: 1.55, lift: 0.015, seed: 3},
    {patch: 0xb08f12, radius: 1.12, lift: 0.03, seed: 11},
    {patch: 0xe8c718, radius: 0.72, lift: 0.045, seed: 23, at: [0.1, 0.05]},
    {patch: 0x241d0c, radius: 0.32, lift: 0.06, seed: 5, at: [0.1, 0.05]},
    {mound: 0xe6c91c, radius: 0.42, height: 0.42, at: [-0.62, -0.32]},
    {mound: 0xc9a914, radius: 0.32, height: 0.3, at: [0.72, 0.48]},
    {
      piece: 'SM_Env_Rock_Small_09',
      scale: 1.8,
      at: [0.85, -0.02, -0.6],
      colour: 0xc7ad2a,
    },
    {
      piece: 'SM_Env_Rock_Small_09',
      scale: 1.4,
      at: [-0.5, -0.02, 0.8],
      turn: 120,
      colour: 0xf2d93a,
    },
    {
      piece: 'SM_Env_Rock_Small_09',
      scale: 1.2,
      at: [0.1, -0.02, -0.95],
      turn: 250,
      colour: 0x8a7a30,
    },
  ],
};

/** Iron sand: a black bed heaped up, with a little rusty grit. */
const ironSand: LandscapeRecipe = {
  key: 'ironSand',
  shadow: true,
  parts: [
    {patch: 0x4a3a2e, radius: 1.6, lift: 0.015, seed: 7},
    {patch: 0x221d1d, radius: 1.3, lift: 0.03, seed: 17},
    {mound: 0x2b2325, radius: 0.72, height: 0.55, at: [-0.38, 0.1]},
    {mound: 0x66341f, radius: 0.5, height: 0.38, at: [0.58, -0.34]},
    {mound: 0x1f1b1c, radius: 0.44, height: 0.32, at: [0.36, 0.64]},
    {
      piece: 'SM_Env_Gravel_Pile_01',
      scale: 0.75,
      at: [0.5, 0.03, 0.15],
      colour: 0x8c482a,
    },
    {
      piece: 'SM_Env_Gravel_Pile_01',
      scale: 0.6,
      at: [-0.3, 0.03, -0.75],
      turn: 140,
      colour: 0x57403a,
    },
  ],
};

/** What lies flat, and so tilts with the ground it lies on. */
export const VENTS: readonly LandscapeRecipe[] = [sulfur];
export const SANDS: readonly LandscapeRecipe[] = [ironSand];

/** The small growth. None of it casts a shadow, and none of it is bigger
 * than a person's waist but for the reeds, so that no resource hides in it or
 * is taken for it. */
export const SCATTER_RECIPES = [
  // The grass is the Samurai pack's leaf cards, a few triangles each; the
  // tall ones are its plumed grass.
  small('tuft', 'SM_Env_Grass_Clump_01', 0.75),
  small('tuftSmall', 'SM_Gen_Env_Grass_03', 0.7),
  small('tussock', 'SM_Env_Grass_Clump_02', 0.75),
  small('reed', 'SM_Env_Grass_Tall_Clump_02', 0.9),
  small('reedWide', 'SM_Gen_Env_Grass_Tall_03', 0.55),
  small('flowersOrange', 'SM_Gen_Env_Flowers_02', 0.8),
  small('flowersPurple', 'SM_Gen_Env_Flowers_06', 0.65),
  small('pebbles', 'SM_Gen_Env_Rock_Pebbles_03', 0.5, 0x77705f),
  small('lilypads', 'SM_Gen_Env_Lilypads_02', 0.75),
  // What the old game scattered besides: stones on the banks, a boulder on
  // the high ground, a fallen log and toadstools in the woods.
  {
    key: 'bankStones',
    shadow: false,
    parts: [
      {
        piece: 'SM_Gen_Env_Rock_01',
        scale: 0.26,
        at: [0, -0.02, 0],
        colour: STONE,
      },
      {
        piece: 'SM_Gen_Env_Rock_02',
        scale: 0.18,
        at: [0.3, -0.02, 0.18],
        turn: 80,
        colour: STONE_DARK,
      },
    ],
  },
  {
    key: 'boulder',
    shadow: true,
    parts: [
      {
        piece: 'SM_Gen_Env_Rock_04',
        scale: 0.5,
        at: [0, -0.06, 0],
        colour: STONE_DARK,
      },
      {
        piece: 'SM_Gen_Env_Rock_01',
        scale: 0.26,
        at: [0.55, -0.03, 0.3],
        turn: 150,
        colour: STONE,
      },
    ],
  },
  small('log', 'SM_Gen_Env_Log_01', 0.7),
  small('mushrooms', 'SM_Gen_Env_Mushroom_01', 0.7),
] as const;
