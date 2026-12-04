/** How worn a tile is by walking, in order: untrodden, a faint track a few
 * have walked, a trail, and a trail beaten by many. */
export const none = 0 as const;
export const faint = 1 as const;
export const trail = 2 as const;
export const beaten = 3 as const;

export type none = typeof none;
export type faint = typeof faint;
export type trail = typeof trail;
export type beaten = typeof beaten;
