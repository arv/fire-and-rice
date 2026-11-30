/** Whether the match is still being played. */
export const playing = 1 as const;
export const over = 2 as const;

export type playing = typeof playing;
export type over = typeof over;
