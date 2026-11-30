/** The two permanent policy choices, two options each. */
export const guilds = 1 as const;
export const freeMarkets = 2 as const;
export const warriorFarmers = 3 as const;
export const warriorClass = 4 as const;

export type guilds = typeof guilds;
export type freeMarkets = typeof freeMarkets;
export type warriorFarmers = typeof warriorFarmers;
export type warriorClass = typeof warriorClass;
