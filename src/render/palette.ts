/** Placeholder colours. Art comes last (docs/rebuild/plan.md). */
import * as Terrain from '../sim/ids/terrainIdEnum.ts';

/** Past the edge of the grid: the colour of ground never seen. */
export const SKY = 0x090b0e;

/** The meadow's range, deep and damp to sun-dried (meadow.ts), as ratios of
 * its olive middle: flat ground is coloured a lit olive and the picture of
 * the patches lightens and darkens it. From the `japan` branch. */
export const grassLush = 0x35531d;
export const grassOlive = 0x4a5b22;
export const grassGold = 0x66592a;

export const TERRAIN_COLOURS: Record<number, number> = {
  [Terrain.flat]: 0x5a6e3e,
  [Terrain.wetFlat]: 0x3d6838,
  [Terrain.hillside]: 0x786b32,
  [Terrain.mountain]: 0x6d7a7c,
  [Terrain.forest]: 0x34521c,
  [Terrain.water]: 0x1c3a36,
};
/** How much bare earth shows through the grass, by ground, 0..1. */
export const TERRAIN_BARE: Record<number, number> = {
  [Terrain.flat]: 0,
  [Terrain.wetFlat]: 0,
  [Terrain.hillside]: 0.38,
  [Terrain.mountain]: 1,
  [Terrain.forest]: 0.3,
  [Terrain.water]: 1,
};
/** How much bare stone, not earth, shows where the ground is bare, 0..1. */
export const TERRAIN_ROCK: Record<number, number> = {
  [Terrain.flat]: 0,
  [Terrain.wetFlat]: 0,
  [Terrain.hillside]: 0.3,
  [Terrain.mountain]: 1,
  [Terrain.forest]: 0,
  [Terrain.water]: 0,
};
/** The mossy, damp ground along a waterline. */
export const BANK_MOSS = 0x233620;
export const SOIL = 0x57411f;
/** Earth the meadow has worn through to: redder than a yard's, and dark
 * enough that a patch of it reads as ground, not as a pale blot. */
export const SOIL_PATCH = 0x5a4a2e;
/** How much of the meadow's patches (colour, then worn earth) each ground
 * takes, 0..1: flat ground all of it, the damper and the higher grounds
 * less, so that the grounds stay as easy to tell apart as the map needs. */
export const MEADOW_SHARE: Record<
  number,
  readonly [colour: number, soil: number]
> = {
  [Terrain.flat]: [1, 1],
  [Terrain.wetFlat]: [0.4, 0],
  [Terrain.hillside]: [0.3, 0.25],
  [Terrain.mountain]: [0, 0],
  [Terrain.forest]: [0.5, 0],
  [Terrain.water]: [0, 0],
};

/** Battle Realms light: a low, golden sun from the left, a warm bounce off
 * the ground, and a cool sky for the shade, so the warm and cold sides of
 * everything pull apart (Erik chose it, docs/rebuild/look-study.md). */
export const SUN_LIGHT = 0xffc27a;
export const SUN_STRENGTH = 3.9;
export const SKY_LIGHT = 0x8a9cc0;
export const GROUND_BOUNCE = 0x7a6030;
export const SKY_STRENGTH = 1.12;
/** The sun's colour under a rain day's gloom, which the golden one goes
 * toward. */
export const RAIN_SUN = 0xd9dde2;
/** Winter's own strengths, which the summer's ease to: the snow was made
 * white under these, and stays so. */
export const WINTER_SUN_STRENGTH = 3.1;
export const WINTER_SKY_STRENGTH = 1.0;
/** The light at midwinter (seasonLook.ts, `winterLight`): a paler, cooler sun
 * and a bluer sky, so that snow in the sun is white. */
export const WINTER_SUN = 0xfff3e8;
export const WINTER_SKY = 0xb4c8e4;
export const WINTER_BOUNCE = 0x4a5262;
/** How much dimmer the winter sun is, so that snow is not burnt out. */
export const WINTER_SUN_DIM = 0.08;
/** How much more the sky lights in winter: the shade on snow is a soft, pale
 * blue, not a deep one. */
export const WINTER_SKY_LIFT = 0.35;
/** Winter's haze: pale and cold, and nearer, so that the distance goes soft
 * and low in contrast. */
export const WINTER_HAZE = 0xc4d0da;
/** How high the sun stands: its height over its reach on the ground. */
export const SUN_HEIGHT = 0.85;
/** Which way over the ground the sun stands from what it lights, not a unit
 * long. The sky's pictures are baked to it (tools/art/sky.ts). */
export const SUN_FROM = {x: -0.8, z: 0.55} as const;
/** The haze that thickens with distance: warm grey-green, as in the valleys
 * of the game. */
export const HAZE = 0x9c8e66;
/** The ground outside the play square is drawn this much darker. */
export const MARGIN_SHADE = 0.55;

/** A worn trail, and the barer, darker earth down its middle. */
export const TRAIL = 0x87744e;
export const TRAIL_TRODDEN = 0x6a5634;
/** Dry, pale stretches of a trail. */
export const TRAIL_DUSTY = 0x998760;
/** The thin, yellowed grass beside one: laid over the grass's own paint,
 * close enough to the meadow's green that a trail's edge is not a halo. */
export const TRAMPLED = 0x6f7434;
/** Rivers and lakes are a dark green-blue, the sea a deeper blue. */
export const WATER = 0x2c6a70;
export const SEA = 0x173a55;
export const SEA_BED = 0x0f2436;

export const WALL = 0xcdb992;
export const GHOST_OK = 0x7ee07e;
export const GHOST_BAD = 0xe05a4e;
export const SELECTION = 0xffe27a;
/** A building's reach, and the plate under one it helps. */
export const REACH = 0xbfe6ff;
export const REACH_HELPED = 0x6fe0ff;
/** The wash over the ground a building in hand needs (siteTint.ts). */
export const SITE = 0xd8f0ff;
/** The frame round a building whose goods are not being collected. */
export const FULL_FRAME = 0xffb21f;

/** The evening behind the menu: a lower, redder sun under an orange sky. */
export const EVENING = {
  /** The haze as it comes out of the grade, so that no line shows where
   * the land ends. */
  sky: 0x9b5227,
  /** The sky over the haze, on the whole (sky/sky.ts). */
  skyColour: 0x8a6a72,
  haze: 0x9a5a34,
  sun: 0xffbe86,
  sunStrength: 3.4,
  sunHeight: 0.62,
  skyLight: 0x8f8298,
  bounce: 0x54402a,
  skyStrength: 1.05,
  exposure: 1.45,
} as const;
