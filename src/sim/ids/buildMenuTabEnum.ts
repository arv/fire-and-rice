/** The five build menu tabs. */
export const food = 0 as const;
export const materials = 1 as const;
export const logistics = 2 as const;
export const military = 3 as const;
export const culture = 4 as const;

export type food = typeof food;
export type materials = typeof materials;
export type logistics = typeof logistics;
export type military = typeof military;
export type culture = typeof culture;
