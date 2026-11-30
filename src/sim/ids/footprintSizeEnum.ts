/** Building sizes. The value is the side of the square in tiles. */
export const S = 1 as const;
export const M = 2 as const;
export const L = 3 as const;

export type S = typeof S;
export type M = typeof M;
export type L = typeof L;
