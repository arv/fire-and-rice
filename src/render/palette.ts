/** Placeholder colours. Art comes last (docs/rebuild/plan.md). */
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {GoodId} from '../sim/ids/types.ts';

export const SKY = 0x20261f;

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

export const PATH_COLOURS: readonly number[] = [0, 0x9c8560, 0xb9b2a2];

export const NODE_COLOURS: Record<number, number> = {
  [Node.tree]: 0x2f5a2c,
  [Node.sapling]: 0x6fa24a,
  [Node.rock]: 0x9a9a9a,
  [Node.sulfurVent]: 0xd9c63f,
  [Node.ironSand]: 0x4a3b36,
  [Node.fish]: 0xa9d4e8,
};

/** By seat. */
export const SEAT_COLOURS: readonly number[] = [
  0x3567c9, 0xc8452f, 0x8a52b8, 0xd79a2b,
];

export const WALL = 0xcdb992;
export const IDLE_MARK = 0xe0392b;
export const GHOST_OK = 0x7ee07e;
export const GHOST_BAD = 0xe05a4e;
export const SELECTION = 0xffe27a;

const GOOD_COLOURS: Partial<Record<GoodId, number>> = {
  [Good.log]: 0x8b5a2b,
  [Good.stone]: 0xb8b8b8,
  [Good.charcoal]: 0x222222,
  [Good.ash]: 0x8d8d86,
  [Good.rice]: 0xf1ead2,
  [Good.straw]: 0xe0c255,
  [Good.fish]: 0x8fc6d6,
  [Good.ironSand]: 0x5a4038,
  [Good.sulfur]: 0xe6d52f,
  [Good.pigIron]: 0x55606b,
  [Good.steel]: 0x9fb3c8,
  [Good.sake]: 0xf4f4f4,
  [Good.tea]: 0x4d8f3a,
  [Good.coin]: 0xf2c230,
};
/** Tools, weapons and whatever has no colour of its own yet. */
const OTHER_GOOD = 0xd07f3c;

export function goodColour(good: number): number {
  return GOOD_COLOURS[good as GoodId] ?? OTHER_GOOD;
}
