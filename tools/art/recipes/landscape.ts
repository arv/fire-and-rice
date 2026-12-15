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

/** A bed of sand laid on the ground, its edge sinking under the grass
 * (tools/art/lib/sandBed.ts). */
export interface SandBed {
  bed: 'sand';
  /** Dark iron sand, or the yellow crust round a sulfur vent. */
  kind: 'iron' | 'sulfur';
  radius: number;
  /** Picks the drifts and the ragged edge. */
  seed: number;
}

export type LandscapePart = LandscapePiece | GroundPatch | Mound | SandBed;

export interface LandscapeRecipe {
  key: string;
  parts: readonly LandscapePart[];
  /** Whether it casts a shadow. The small growth does not. */
  shadow: boolean;
  /** Whether it has a bed that is laid onto the ground (`SandBed`), so that
   * it keeps its height over the ground under each vertex. */
  draped?: boolean;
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
    if ('bed' in part) return {...part, radius: part.radius * k};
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

/**
 * The pack's boulders at scale 1, as someone walking up to one meets them,
 * measured on the pieces: half its length (along its own x) and half its
 * width, and how high it stands, in metres. They are blocks more than
 * domes: nearly as wide at knee height as on the ground.
 */
const BOULDERS: Readonly<
  Record<string, {half: readonly [number, number]; height: number}>
> = {
  SM_Gen_Env_Rock_01: {half: [1.2, 0.95], height: 1.15},
  SM_Gen_Env_Rock_02: {half: [1.05, 1.05], height: 1.41},
  SM_Gen_Env_Rock_03: {half: [0.67, 0.6], height: 1},
  SM_Gen_Env_Rock_05: {half: [1.9, 0.95], height: 1.87},
  SM_Gen_Env_Rock_06: {half: [1.75, 1.38], height: 2.06},
  SM_Gen_Env_Rock_07: {half: [2.3, 2], height: 1.52},
};

/** A boulder of an outcrop from above, taken for an oval: where its middle
 * is about the outcrop's own, half its length and width, how far its length
 * is turned from east (radians, as three.js turns about y), and how high it
 * stands over the ground, in metres. */
export interface Boulder {
  x: number;
  z: number;
  half: readonly [number, number];
  turn: number;
  height: number;
}

/** The boulders of each outcrop, for standing somebody at one
 * (src/render/gatherSpot.ts). Its pebbles are stepped over. */
export const OUTCROPS: ReadonlyMap<string, readonly Boulder[]> = new Map(
  ROCKS.map(({key, parts}) => [
    key,
    parts.flatMap((part): Boulder[] => {
      const size = 'piece' in part ? BOULDERS[part.piece] : undefined;
      if (!size || !('piece' in part)) return [];
      const [wide, high, deep] =
        typeof part.scale === 'number'
          ? [part.scale, part.scale, part.scale]
          : part.scale;
      const [x, y, z] = part.at ?? [0, 0, 0];
      return [
        {
          x,
          z,
          half: [size.half[0] * wide, size.half[1] * deep],
          turn: ((part.turn ?? 0) * Math.PI) / 180,
          height: size.height * high + y,
        },
      ];
    }),
  ]),
);

/** A vent's heaps and stones: yellow crusted lumps and stained rocks about
 * its bed (`sulfurBed`). */
const sulfur: LandscapeRecipe = {
  key: 'sulfur',
  shadow: true,
  parts: grown(1.7, [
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

/** Iron sand: a bed of dark grey-brown sand laid on the ground in low
 * rippled drifts, thinning raggedly into the grass. No raised pad: the bed is a sheet, not a slab. */
const ironSand: LandscapeRecipe = {
  key: 'ironSand',
  shadow: false,
  draped: true,
  parts: grown(1.65, [{bed: 'sand', kind: 'iron', radius: 2.2, seed: 7}]),
};

/** What lies flat, and so tilts with the ground it lies on. */
export const VENTS: readonly LandscapeRecipe[] = [sulfur];
/** A vent's bed: scorched earth round a pale sulfur crust, laid on the ground
 * like the sand and fading into it. */
const sulfurBed: LandscapeRecipe = {
  key: 'sulfurBed',
  shadow: false,
  draped: true,
  parts: grown(1.7, [{bed: 'sand', kind: 'sulfur', radius: 1.9, seed: 3}]),
};

/** Beds laid on the ground. */
export const SANDS: readonly LandscapeRecipe[] = [ironSand, sulfurBed];

/**
 * The bridges over the rivers' fords (src/render/bridge.ts): arched, with
 * rails, the pack's own. The long one spans a river as the map generator
 * makes them; the short one a narrow stream. Each is laid with its length
 * along the pack's x axis, and as the pack made it, but for a stretch along
 * its length to fit the banks.
 */
export interface BridgeDesign {
  key: string;
  /** The pack's length and width, and how high the planks stand over its
   * ends at the top of the arch, in metres. */
  length: number;
  width: number;
  rise: number;
  /** How far the planks stand over the foot of the piece at its ends. */
  foot: number;
}

export const BRIDGES: readonly (LandscapeRecipe & BridgeDesign)[] = [
  {
    key: 'bridgeLong',
    shadow: true,
    parts: [{piece: 'SM_Bld_Bridge_01', scale: 1}],
    length: 15.82,
    width: 4.92,
    rise: 1.4,
    foot: 0.1,
  },
  {
    key: 'bridgeShort',
    shadow: true,
    parts: [{piece: 'SM_Bld_Bridge_02', scale: 1}],
    length: 7.6,
    width: 2.56,
    rise: 0.8,
    foot: 0.1,
  },
];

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
  // The spring's other flowers, open on the meadow in the first half of the
  // year only (src/render/seasonLook.ts).
  small('flowersWhite', 'SM_Gen_Env_Flowers_01', 0.7),
  // Not placed any more (landscapePlan.ts): kept so that the built art is
  // still what these sources make, until the art is next remade.
  small('flowersPink', 'SM_Gen_Env_Flowers_04', 0.7),
  small('flowersYellow', 'SM_Gen_Env_Flowers_07', 0.7),
  // The pack's piles of fallen petals and leaves: under a tree while it is
  // shedding, and gone otherwise (the shader scales them to nothing).
  small('litterCherry0', 'SM_Env_Cherry_Blossom_Pile_01', 0.8),
  small('litterCherry1', 'SM_Env_Cherry_Blossom_Pile_02', 0.8),
  small('litterMaple0', 'SM_Env_Maple_Pile_01', 0.8),
  small('litterMaple1', 'SM_Env_Maple_Pile_02', 0.8),
  small('litterGinkgo0', 'SM_Env_Ginko_Pile_01', 0.8),
  small('litterGinkgo1', 'SM_Env_Ginko_Pile_02', 0.8),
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
  // A few small stones half sunk in the meadow: low, so that they read as
  // litter on open ground, never as a deposit or as something in the way.
  {
    key: 'fieldStones',
    shadow: false,
    parts: [
      {
        piece: 'SM_Gen_Env_Rock_01',
        scale: 0.2,
        at: [0, -0.05, 0],
        colour: STONE,
      },
      {
        piece: 'SM_Gen_Env_Rock_02',
        scale: 0.15,
        at: [0.32, -0.04, 0.2],
        turn: 80,
        colour: STONE_DARK,
      },
      {
        piece: 'SM_Gen_Env_Rock_01',
        scale: 0.11,
        at: [-0.26, -0.03, 0.28],
        turn: 200,
        colour: STONE,
      },
    ],
  },
  small('log', 'SM_Gen_Env_Log_01', 0.7),
  small('mushrooms', 'SM_Gen_Env_Mushroom_01', 0.7),
] as const;
