/** One active ability per soldier type. */
export const spearWall = 1 as const;
export const volley = 2 as const;
export const charge = 3 as const;

export type spearWall = typeof spearWall;
export type volley = typeof volley;
export type charge = typeof charge;
