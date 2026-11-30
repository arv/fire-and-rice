/** What ground a building may stand on (sim/footprint.ts). */
export const buildable = 0 as const;
export const wetFlat = 1 as const;
export const hillside = 2 as const;
export const byWater = 3 as const;
export const coast = 4 as const;
export const onRock = 5 as const;
export const onIronSand = 6 as const;
export const besideCastle = 7 as const;

export type buildable = typeof buildable;
export type wetFlat = typeof wetFlat;
export type hillside = typeof hillside;
export type byWater = typeof byWater;
export type coast = typeof coast;
export type onRock = typeof onRock;
export type onIronSand = typeof onIronSand;
export type besideCastle = typeof besideCastle;
