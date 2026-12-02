/** Why a smithy forges the good it does (systems/smithing.ts). */
export const none = 0 as const;
/** A post stands empty for want of this tool. */
export const post = 1 as const;
/** A building site's builder wants this hammer. */
export const site = 2 as const;
/** A soldier ordered at a barracks or castle waits for this gear. */
export const soldier = 3 as const;
/** The player's list wants more of it in store. */
export const list = 4 as const;

export type none = typeof none;
export type post = typeof post;
export type site = typeof site;
export type soldier = typeof soldier;
export type list = typeof list;
