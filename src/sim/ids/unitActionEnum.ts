/** What a unit is visibly doing; the renderer animates from this. */
export const idle = 0 as const;
export const walk = 1 as const;
export const work = 2 as const;
export const fight = 3 as const;
export const dead = 4 as const;

export type idle = typeof idle;
export type walk = typeof walk;
export type work = typeof work;
export type fight = typeof fight;
export type dead = typeof dead;
