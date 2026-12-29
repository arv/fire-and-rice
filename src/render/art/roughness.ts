/**
 * How rough each texture of the atlas is, texel by texel: 0 a mirror, 1 dull.
 * The pack has no such maps (docs/rebuild/art.md, "Roughness"), so they are
 * read off its paint, which draws a tile's worn face lighter than the gap
 * under it and bare wood in another colour than the lacquer on it.
 *
 * A texture with no rule here is dull all over, and is drawn just as it would
 * be with no roughness at all.
 */

/** Smooth paint with no picture of its own, for what is coloured by vertex:
 * lacquered armour, polished steel (tools/art/lib/surfaces.ts). */
export const GLAZE = 'glaze';

/** A texel's roughness, by its colour in bytes and where on the sheet it is,
 * both 0..1 from the top left. */
type Rule = (r: number, g: number, b: number, u: number, v: number) => number;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** From `a` to `b` as `x` goes from `from` to `to`. */
const ramp = (x: number, from: number, to: number, a: number, b: number) =>
  a + (b - a) * clamp01((x - from) / (to - from));

const light = (r: number, g: number, b: number): number =>
  0.3 * r + 0.59 * g + 0.11 * b;

/** Boards: planed on their faces, dull in the gaps. */
const boards = (r: number, g: number, b: number): number =>
  ramp(light(r, g, b), 25, 75, 1, 0.65);

/** Dark timber round pale plaster, which is dull. */
const framed: Rule = (r, g, b) =>
  Math.max(boards(r, g, b), ramp(light(r, g, b), 85, 140, 0.65, 1));

/** Red lacquer, worn through to dull wood. */
const lacquered = (r: number, g: number): number =>
  ramp(r - g, 30, 75, 0.95, 0.42);

const stones: Rule = (r, g, b) => ramp(light(r, g, b), 60, 108, 1, 0.72);

/** Grey fired tiles, and the sheet's strip of brown boards beside them. */
const tiles: Rule = (r, g, b) => {
  const fired = ramp(light(r, g, b), 28, 64, 0.95, 0.55);
  const wood = clamp01((r - b) / 12);
  return fired + (boards(r, g, b) - fired) * wood;
};

/** The pack's shared sheet of plain colours, dull because one grey is steel
 * here and stone there. Only its patch of lacquer says what it is. */
const sheet: Rule = (r, g, b, u, v) =>
  u < 0.5 && v < 0.25 ? lacquered(r, g) : 1;

const RULES: Record<string, Rule> = {
  [GLAZE]: () => 0.35,
  'T_Roof_01_TGA.png': tiles,
  'T_PolygonSamuraiEmpire_01_A.png': sheet,
  'T_Planks_Painted_Red_01.png': lacquered,
  'T_Wall_01_Combined.png': framed,
  'T_Wall_02_Combined.png': framed,
  'T_Wall_Planks_01_Combined.png': boards,
  'T_Wall_Planks_02_Combined.png': boards,
  'T_Wall_Planks_03.png': boards,
  'T_Planks_01.png': boards,
  'T_Ceiling_01.png': boards,
  'T_Stone_Wall_01.png': stones,
};

/** The step between two roughnesses, in bytes: finer than shows, and coarse
 * enough that the maps add little to the download. */
const STEP = 8;

/**
 * Writes the roughness of a square RGBA picture with no holes in it into its
 * alpha, which such a picture has no other use for: 255 is dull. The colours
 * are left alone.
 */
export function writeRoughness(
  data: Uint8Array | Uint8ClampedArray,
  size: number,
  name: string,
): void {
  const rule = RULES[name];
  for (let i = 0; i < size * size; i++) {
    const at = i * 4;
    const rough = rule
      ? rule(
          data[at]!,
          data[at + 1]!,
          data[at + 2]!,
          (i % size) / size,
          Math.floor(i / size) / size,
        )
      : 1;
    data[at + 3] = Math.min(255, Math.round((rough * 255) / STEP) * STEP);
  }
}
