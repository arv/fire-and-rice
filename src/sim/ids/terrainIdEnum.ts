/** A tile's ground (defs/terrain.ts holds the rules). */
export const flat = 0 as const;
export const wetFlat = 1 as const;
export const hillside = 2 as const;
export const mountain = 3 as const;
export const forest = 4 as const;
export const water = 5 as const;

export type flat = typeof flat;
export type wetFlat = typeof wetFlat;
export type hillside = typeof hillside;
export type mountain = typeof mountain;
export type forest = typeof forest;
export type water = typeof water;
