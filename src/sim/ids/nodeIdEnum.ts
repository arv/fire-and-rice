/** What stands on a tile: a resource a building works. */
export const none = 0 as const;
export const tree = 1 as const;
export const sapling = 2 as const;
export const rock = 3 as const;
export const sulfurVent = 4 as const;
export const ironSand = 5 as const;
export const fish = 6 as const;

export type none = typeof none;
export type tree = typeof tree;
export type sapling = typeof sapling;
export type rock = typeof rock;
export type sulfurVent = typeof sulfurVent;
export type ironSand = typeof ironSand;
export type fish = typeof fish;
