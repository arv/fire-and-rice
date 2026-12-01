/** Who may compete for a good: what a distribution priority list orders
 * (hand-off section 3). Not the same as building types: one smithy competes
 * as two, and recruiting, food and stipends are not buildings. */
export const construction = 1 as const;
export const upgrade = 2 as const;
export const charcoalKiln = 3 as const;
export const tatara = 4 as const;
export const smithy = 5 as const;
export const smithyMatchlocks = 6 as const;
export const swordsmith = 7 as const;
export const powderMill = 8 as const;
export const recruitment = 9 as const;
export const brewery = 10 as const;
export const workerFood = 11 as const;
export const stipends = 12 as const;
export const stable = 13 as const;
export const market = 14 as const;
export const teaHouse = 15 as const;
/** Soldiers' gear at a castle, and sake for garrisons. */
export const military = 16 as const;
/** The coin a harbour buys saltpetre with. */
export const imports = 17 as const;

export type construction = typeof construction;
export type upgrade = typeof upgrade;
export type charcoalKiln = typeof charcoalKiln;
export type tatara = typeof tatara;
export type smithy = typeof smithy;
export type smithyMatchlocks = typeof smithyMatchlocks;
export type swordsmith = typeof swordsmith;
export type powderMill = typeof powderMill;
export type recruitment = typeof recruitment;
export type brewery = typeof brewery;
export type workerFood = typeof workerFood;
export type stipends = typeof stipends;
export type stable = typeof stable;
export type market = typeof market;
export type teaHouse = typeof teaHouse;
export type military = typeof military;
export type imports = typeof imports;
