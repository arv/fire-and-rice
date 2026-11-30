/** Why a building is or is not working; drives the idle icon on the map. */
export const ok = 0 as const;
export const noWorker = 1 as const;
export const noTool = 2 as const;
export const noMaterials = 3 as const;
export const noInput = 4 as const;
export const noFood = 5 as const;
export const outputFull = 6 as const;
export const noResource = 7 as const;
export const unreachable = 8 as const;
export const paused = 9 as const;

export type ok = typeof ok;
export type noWorker = typeof noWorker;
export type noTool = typeof noTool;
export type noMaterials = typeof noMaterials;
export type noInput = typeof noInput;
export type noFood = typeof noFood;
export type outputFull = typeof outputFull;
export type noResource = typeof noResource;
export type unreachable = typeof unreachable;
export type paused = typeof paused;
