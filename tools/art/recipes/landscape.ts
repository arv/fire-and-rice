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

/** A recipe's parts, all of them `k` times as big and as far apart. */
function grown(k: number, parts: readonly LandscapePart[]): LandscapePart[] {
  return parts.map((part): LandscapePart => {
    if ('piece' in part) {
      const [x, y, z] = part.at ?? [0, 0, 0];
      const scale =
        typeof part.scale === 'number'
          ? part.scale * k
          : (part.scale.map(v => v * k) as unknown as [number, number, number]);
      return {...part, scale, at: [x * k, y * k, z * k]};
    }
    if ('patch' in part) {
      return {
        ...part,
        radius: part.radius * k,
        at: part.at ? [part.at[0] * k, part.at[1] * k] : undefined,
      } as LandscapePart;
    }
    return {
      ...part,
      radius: part.radius * k,
      height: part.height * k,
      at: [part.at[0] * k, part.at[1] * k],
    };
  });
}

export const STUMPS: readonly LandscapeRecipe[] = [
  {
    key: 'stump',
    shadow: true,
    parts: [{piece: 'SM_Gen_Env_Stump_03', scale: 0.75}],
  },
];

const STONE = 0x8a8272;
const STONE_DARK = 0x524d43;
const STONE_PALE = 0xa8a08e;
const MOSS = 0x4a5a30;

/** A rock outcrop to quarry: three weathered boulders in warm greys, set in
 * the ground with moss at their feet, as high as a person. */
export const ROCKS: readonly LandscapeRecipe[] = [
  {
    key: 'rock1',
    shadow: true,
    parts: grown(1.35, [
      {mound: MOSS, radius: 1.45, height: 0.14, at: [0.1, 0.1]},
      {
        piece: 'SM_Gen_Env_Rock_06',
        scale: 0.62,
        at: [-0.3, -0.2, -0.15],
        colour: STONE,
      },
      {
        piece: 'SM_Gen_Env_Rock_05',
        scale: 0.5,
        at: [0.8, -0.14, 0.25],
        turn: 40,
        colour: STONE_PALE,
      },
      {
        piece: 'SM_Gen_Env_Rock_01',
        scale: 0.42,
        at: [-0.15, -0.1, 0.85],
        turn: 100,
        colour: STONE_DARK,
      },
      {
        piece: 'SM_Gen_Env_Rock_Pebbles_05',
        scale: 0.9,
        at: [0.9, 0, -0.8],
        colour: STONE_PALE,
      },
    ]),
  },
  {
    key: 'rock2',
    shadow: true,
    parts: grown(1.35, [
      {mound: MOSS, radius: 1.35, height: 0.12, at: [-0.1, 0.05]},
      {
        piece: 'SM_Gen_Env_Rock_07',
        scale: 0.5,
        at: [0.15, -0.2, -0.2],
        colour: STONE_PALE,
      },
      {
        piece: 'SM_Gen_Env_Rock_02',
        scale: 0.55,
        at: [-0.8, -0.14, 0.3],
        turn: 70,
        colour: STONE,
      },
      {
        piece: 'SM_Gen_Env_Rock_03',
        scale: 0.55,
        at: [0.55, -0.1, 0.7],
        turn: 200,
        colour: STONE_DARK,
      },
      {
        piece: 'SM_Gen_Env_Rock_Pebbles_03',
        scale: 1,
        at: [-0.7, 0, -0.85],
        colour: STONE,
      },
    ]),
  },
];

/** A vent: a crust of pale sulfur round a dark mouth, in earth scorched
 * brown-black that fades into the ground, yellow-stained stones about it. */
const sulfur: LandscapeRecipe = {
  key: 'sulfur',
  shadow: true,
  parts: grown(1.7, [
    {patch: 0x3e3526, radius: 1.75, lift: 0.012, seed: 3},
    {patch: 0x5b4d28, radius: 1.3, lift: 0.02, seed: 13, at: [0.05, 0.05]},
    {patch: 0xbfa832, radius: 0.95, lift: 0.03, seed: 11, at: [0.1, 0.05]},
    {patch: 0xe6d247, radius: 0.62, lift: 0.04, seed: 23, at: [0.12, 0.05]},
    {patch: 0x1d170b, radius: 0.28, lift: 0.05, seed: 5, at: [0.12, 0.05]},
    {mound: 0xcdb533, radius: 0.5, height: 0.34, at: [-0.7, -0.4]},
    {mound: 0xa8932a, radius: 0.36, height: 0.24, at: [0.8, 0.55]},
    {
      piece: 'SM_Gen_Env_Rock_03',
      scale: 0.42,
      at: [0.95, -0.1, -0.7],
      colour: 0xa89a50,
    },
    {
      piece: 'SM_Gen_Env_Rock_01',
      scale: 0.3,
      at: [-0.6, -0.04, 0.85],
      turn: 120,
      colour: 0x8a7e46,
    },
    {
      piece: 'SM_Gen_Env_Rock_Pebbles_03',
      scale: 1,
      at: [0.1, 0, -1.05],
      colour: 0xb7a54a,
    },
  ]),
};

/** Iron sand: a dark bed in the earth with black and rust heaps and loose
 * black stones, the bed's edge breaking up into the ground. */
const ironSand: LandscapeRecipe = {
  key: 'ironSand',
  shadow: true,
  parts: grown(1.65, [
    {patch: 0x3a2e25, radius: 1.8, lift: 0.012, seed: 7},
    {patch: 0x2a2220, radius: 1.45, lift: 0.02, seed: 19, at: [-0.05, 0.05]},
    {patch: 0x171416, radius: 1.05, lift: 0.03, seed: 17},
    {mound: 0x1c181a, radius: 0.85, height: 0.5, at: [-0.4, 0.1]},
    {mound: 0x7a3a1c, radius: 0.55, height: 0.36, at: [0.62, -0.38]},
    {mound: 0x2a2224, radius: 0.5, height: 0.32, at: [0.34, 0.66]},
    {mound: 0x5a2e1a, radius: 0.34, height: 0.22, at: [-0.7, -0.7]},
    {
      piece: 'SM_Env_Gravel_Pile_01',
      scale: 0.8,
      at: [0.5, 0.03, 0.15],
      colour: 0x8c482a,
    },
    {
      piece: 'SM_Gen_Env_Rock_01',
      scale: 0.3,
      at: [-0.95, -0.04, 0.4],
      turn: 60,
      colour: 0x2b2527,
    },
    {
      piece: 'SM_Gen_Env_Rock_03',
      scale: 0.26,
      at: [0.1, -0.03, -0.95],
      turn: 200,
      colour: 0x3a2f2b,
    },
  ]),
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
