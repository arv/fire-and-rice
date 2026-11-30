/** Village, Domain, Province. */
export const village = 1 as const;
export const domain = 2 as const;
export const province = 3 as const;

export type village = typeof village;
export type domain = typeof domain;
export type province = typeof province;
