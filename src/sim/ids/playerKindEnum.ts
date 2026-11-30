/** Who sits in a seat. */
export const human = 1 as const;
export const ai = 2 as const;

export type human = typeof human;
export type ai = typeof ai;
