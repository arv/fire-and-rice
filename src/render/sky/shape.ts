/**
 * How the sky's two pictures are laid out, for the bake (tools/art/sky.ts)
 * and for what draws them (sky.ts). Both are turned so that the sky's sun
 * stands where the scene's does (palette.ts, `SUN_FROM`).
 */

/** The brightness a picture's white stands for, where the whole sky's mean is
 * 1 in each channel: what is brighter, the sun and little else, is cut to it. */
export const SKY_PEAK = 4;

/** The strip behind the menu: this many radians of the view, the middle of it
 * north, and up from the horizon. */
export const STRIP_WIDE = (120 * Math.PI) / 180;
export const STRIP_HIGH = (8 * Math.PI) / 180;
/** How many times smaller than life the strip's sky is drawn. The menu sees
 * under seven degrees of it, which at its own size is one bank of cloud. */
export const STRIP_SHRINK = 2;
