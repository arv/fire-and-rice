/** In-place upgrades (defs/upgrades.ts). */
export const fort = 1 as const;
export const castle = 2 as const;
export const irrigationWeir = 3 as const;
export const fertilising = 4 as const;
export const foldedSteel = 5 as const;
export const stoneWalls = 6 as const;
export const volleyDrill = 7 as const;

export type fort = typeof fort;
export type castle = typeof castle;
export type irrigationWeir = typeof irrigationWeir;
export type fertilising = typeof fertilising;
export type foldedSteel = typeof foldedSteel;
export type stoneWalls = typeof stoneWalls;
export type volleyDrill = typeof volleyDrill;
