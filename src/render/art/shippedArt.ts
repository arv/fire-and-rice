/**
 * The art a production build carries (build/shipArtPlugin.ts): the name of its
 * two files under /art/, or '' in a build made without it. The dev server has
 * none of these and serves the art its own way.
 */
declare const __ART_KEY__: string;

export const SHIPPED_ART: string =
  typeof __ART_KEY__ === 'string' ? __ART_KEY__ : '';

/** Whether this page can have the art at all. */
export const ART_POSSIBLE: boolean = import.meta.env?.DEV || SHIPPED_ART !== '';
