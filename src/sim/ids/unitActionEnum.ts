/** What a unit is visibly doing; the renderer animates from this. */
export const idle = 0 as const;
export const walk = 1 as const;
export const work = 2 as const;
export const fight = 3 as const;
export const dead = 4 as const;
/** Taking a load up from a pile or the ground, and setting one down. These
 * two are only published (systems/handling.ts works them out from what the
 * unit is doing): a unit's own `action` is never either. */
export const pickUp = 5 as const;
export const putDown = 6 as const;

export type idle = typeof idle;
export type walk = typeof walk;
export type work = typeof work;
export type fight = typeof fight;
export type dead = typeof dead;
export type pickUp = typeof pickUp;
export type putDown = typeof putDown;
