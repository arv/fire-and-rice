/** Where a load is taken from or set down: which of a building's piles, or
 * the ground a gatherer won it from. */
export const none = 0 as const;
/** Finished goods at the door. */
export const outputs = 1 as const;
/** What the building has in hand to work with. */
export const inputs = 2 as const;
/** A store's shelves. */
export const stock = 3 as const;
/** The materials of a site or an upgrade. */
export const materials = 4 as const;
/** A harbour's quay, for a boat. */
export const quay = 5 as const;
/** The ground beside the tree, rock, sand or water it came from. */
export const ground = 6 as const;

export type none = typeof none;
export type outputs = typeof outputs;
export type inputs = typeof inputs;
export type stock = typeof stock;
export type materials = typeof materials;
export type quay = typeof quay;
export type ground = typeof ground;
