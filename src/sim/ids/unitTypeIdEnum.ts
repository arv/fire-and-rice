/** What moves on the map. A worker is told apart by its profession. */
export const settler = 1 as const;
export const worker = 2 as const;
export const packHorse = 3 as const;
export const boat = 4 as const;
export const ashigaru = 5 as const;
export const musketeer = 6 as const;
export const samurai = 7 as const;

export type settler = typeof settler;
export type worker = typeof worker;
export type packHorse = typeof packHorse;
export type boat = typeof boat;
export type ashigaru = typeof ashigaru;
export type musketeer = typeof musketeer;
export type samurai = typeof samurai;
