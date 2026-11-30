/** Sandbox switches, honoured only when the world allows admin. */
export const toggleInstantBuild = 1 as const;
export const grantGoods = 2 as const;
export const spawnUnit = 3 as const;

export type toggleInstantBuild = typeof toggleInstantBuild;
export type grantGoods = typeof grantGoods;
export type spawnUnit = typeof spawnUnit;
