/** A building is a site until its last material is built in. */
export const site = 0 as const;
export const built = 1 as const;

export type site = typeof site;
export type built = typeof built;
