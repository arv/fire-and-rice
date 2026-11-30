/** Placeholder colours. Art comes last (docs/rebuild/plan.md). */
import * as Terrain from '../sim/ids/terrainIdEnum.ts';

/** Past the edge of the grid: the colour of ground never seen. */
export const SKY = 0x090b0e;

export const TERRAIN_COLOURS: Record<number, number> = {
  [Terrain.flat]: 0x7d9c4e,
  [Terrain.wetFlat]: 0x6f9a74,
  [Terrain.hillside]: 0xa39a5a,
  [Terrain.mountain]: 0x7d7872,
  [Terrain.forest]: 0x4f7140,
  [Terrain.water]: 0x3e6f94,
};
/** The ground outside the play square is drawn this much darker. */
export const MARGIN_SHADE = 0.55;

export const PATH_COLOURS: readonly number[] = [0, 0xa68a5c, 0xc9bda2];
/** Rivers and lakes are a pale green-blue, the sea a deep blue. */
export const WATER = 0x4f95a6;
export const SEA = 0x23537d;
export const SEA_BED = 0x234a6a;

/** By seat. */
export const SEAT_COLOURS: readonly number[] = [
  0x3567c9, 0xc8452f, 0x8a52b8, 0xd79a2b,
];

export const WALL = 0xcdb992;
export const GHOST_OK = 0x7ee07e;
export const GHOST_BAD = 0xe05a4e;
export const SELECTION = 0xffe27a;
/** The frame round a building whose goods are not being collected. */
export const FULL_FRAME = 0xffb21f;
