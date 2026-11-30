/** What a tile is paved with. */
export const none = 0 as const;
export const trail = 1 as const;
export const road = 2 as const;

export type none = typeof none;
export type trail = typeof trail;
export type road = typeof road;
