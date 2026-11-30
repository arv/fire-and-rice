/** The standing order a player gave a unit. */
export const none = 0 as const;
export const move = 1 as const;
export const attack = 2 as const;
export const attackMove = 3 as const;
export const hold = 4 as const;
export const patrol = 5 as const;

export type none = typeof none;
export type move = typeof move;
export type attack = typeof attack;
export type attackMove = typeof attackMove;
export type hold = typeof hold;
export type patrol = typeof patrol;
