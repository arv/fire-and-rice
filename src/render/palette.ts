/** Placeholder colours. Art comes last (docs/rebuild/plan.md). */
import * as Terrain from '../sim/ids/terrainIdEnum.ts';

/** Past the edge of the grid: the colour of ground never seen. */
export const SKY = 0x090b0e;

export const TERRAIN_COLOURS: Record<number, number> = {
  [Terrain.flat]: 0x517a30,
  [Terrain.wetFlat]: 0x3d6838,
  [Terrain.hillside]: 0x786b32,
  [Terrain.mountain]: 0x706f62,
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
export const SOIL = 0x57411f;

/** Battle Realms light: a low, golden sun from the left, and a cool, dim
 * sky for the shade, so the warm and cold sides of everything pull apart. */
export const SUN_LIGHT = 0xffd49a;
export const SUN_STRENGTH = 3.1;
export const SKY_LIGHT = 0x93aac4;
export const GROUND_BOUNCE = 0x5a5a30;
export const SKY_STRENGTH = 1.0;
/** How high the sun stands: its height over its reach on the ground. */
export const SUN_HEIGHT = 1.05;
/** The haze that thickens with distance: warm grey-green, as in the valleys
 * of the game. */
export const HAZE = 0x8f9a74;
/** The ground outside the play square is drawn this much darker. */
export const MARGIN_SHADE = 0.55;

/** A worn trail, and the barer, darker earth down its middle. */
export const TRAIL = 0x87744e;
export const TRAIL_TRODDEN = 0x6a5634;
/** Dry, pale stretches of a trail. */
export const TRAIL_DUSTY = 0x998760;
/** The thin, yellowed grass beside one: laid over the grass's own paint. */
export const TRAMPLED = 0x8d8a3c;
/** A road's paving stone. */
export const STONE_ROAD = 0x858070;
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
/** The frame round a building whose goods are not being collected. */
export const FULL_FRAME = 0xffb21f;
