/** What stands in a paddy's field. A building that grows nothing is fallow. */
export const fallow = 0 as const;
export const growing = 1 as const;
export const ripe = 2 as const;

export type fallow = typeof fallow;
export type growing = typeof growing;
export type ripe = typeof ripe;
