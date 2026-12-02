/**
 * The pack's own tiled roof, laid piece by piece (`SM_Bld_Roof_*`): tile
 * slopes, eave skirts with their end caps, a ridge cap and the gable ends.
 * Every helper returns plain parts. docs/rebuild/art.md says how the pieces
 * measure and where their pivots are.
 */
import type {Part, PiecePart, Vec3} from './types.ts';

/** Straight tile slope: 2.5 m along the eave, 2.5 m up the slope, 2.12 m up. */
const SLOPE_LENGTH = 2.5;
const SLOPE_RUN = 2.5;
const SLOPE_RISE = 2.12;
/** The gable-end board is 2.0 m up over the same 2.5 m run. */
const END_RISE = 2;
/** The eave skirt runs 2.48 m out and drops 1.37 m. */
const SKIRT_RUN = 2.48;

/**
 * What the tiles are, by tier (Erik, 2026-12-02): thatch in the village, brown
 * tiles in tier II (`red`, the name the designs use) and grey-blue-black ones
 * in tier III (`blue`), which the headquarters and the castle wear too. The
 * pack's tile texture is a dark slate, and its shading is kept: these are
 * factors the texture is multiplied by. `slate` is the pack's own.
 */
export const ROOF_TINTS = {
  slate: undefined,
  blue: [1.3, 1.7, 2.25],
  red: [2.7, 1.65, 1.05],
} as const satisfies Record<string, Vec3 | undefined>;
export type RoofColour = keyof typeof ROOF_TINTS;
const ROOF_COLOUR: RoofColour = 'blue';

/** The colour of a roof that names one, else the castle's and headquarters'.
 * The preview and the dev scene can try others on those: `?roof=red`. */
function chosen(
  named?: RoofColour,
): readonly [number, number, number] | undefined {
  if (named) return ROOF_TINTS[named];
  const asked =
    typeof location === 'undefined'
      ? null
      : new URLSearchParams(location.search).get('roof');
  const name =
    asked && asked in ROOF_TINTS ? (asked as RoofColour) : ROOF_COLOUR;
  return ROOF_TINTS[name];
}

function piece(
  name: string,
  at: Vec3,
  turn: number,
  scale: Vec3,
  tint?: readonly [number, number, number],
): PiecePart {
  const part: PiecePart = {piece: `SM_Bld_${name}`, at, turn, scale};
  if (tint) part.tint = tint;
  return part;
}

/**
 * The height for a roof's eave line (its `at[1]`) so that its slope passes
 * 0.2 m over the top of the walls below it, and clears their posts (which
 * stand 0.1 m over the walls). `half` is how far the wall is from the ridge,
 * across the slope. A roof set lower than this lets the plaster and the posts
 * show through the tiles: src/render/art/roofClearance.test.ts checks it.
 */
export function eaveY(
  wallTop: number,
  half: number,
  run: number,
  rise: number,
): number {
  // The corner posts are 0.45 m thick and so reach 0.25 m past the wall.
  return wallTop + 0.2 - (rise * (run - half - 0.25)) / run;
}

export interface TileGable {
  /** The middle of the ridge's foot: the eave line height, ridge height
   * is `at[1] + rise`. */
  at: Vec3;
  /** Turn about the up axis: 0 puts the ridge along x, 90 along z. */
  turn?: number;
  /** Length of the ridge, end to end. */
  length: number;
  /** Eave to ridge, level. */
  run: number;
  /** Eave to ridge, up. */
  rise: number;
  /** How far the skirt reaches past the eave line, level. */
  overhang?: number;
  /**
   * Which gable ends are closed, the low-x end and then the high-x end. An
   * end left open runs into another roof.
   */
  ends?: readonly [boolean, boolean];
  /** The tiles' colour; the castle's and headquarters' when left out. Which
   * kind of building wears which is in docs/rebuild/building-style.md. */
  colour?: RoofColour;
}

/** Rotate a point about y, then move it to `at`. */
function place(at: Vec3, turn: number, x: number, y: number, z: number): Vec3 {
  const r = (turn * Math.PI) / 180;
  return [
    at[0] + x * Math.cos(r) + z * Math.sin(r),
    at[1] + y,
    at[2] - x * Math.sin(r) + z * Math.cos(r),
  ];
}

/**
 * A gabled roof of the pack's tiles: a slope each side of a ridge, the eave
 * skirt hanging past the walls, a cap along the ridge, and the pack's own
 * gable board at each end.
 */
export function tileGable(spec: TileGable): Part[] {
  const turn = spec.turn ?? 0;
  const count = Math.max(1, Math.round(spec.length / SLOPE_LENGTH));
  const step = spec.length / count;
  const sx = step / SLOPE_LENGTH;
  const sz = spec.run / SLOPE_RUN;
  const sy = spec.rise / SLOPE_RISE;
  const over = spec.overhang ?? 0.9;
  const skirt = over / SKIRT_RUN;
  const x0 = -spec.length / 2;
  const parts: Part[] = [];
  const tint = chosen(spec.colour);
  const add = (
    name: string,
    x: number,
    y: number,
    z: number,
    extra: number,
    scale: Vec3,
  ): void => {
    parts.push(
      piece(name, place(spec.at, turn, x, y, z), turn + extra, scale, tint),
    );
  };
  for (let i = 0; i < count; i++) {
    const left = x0 + i * step;
    // South slope: the pack's pivot is at the eave, the slope climbs to -z.
    add('Roof_01', left, 0, spec.run, 0, [sx, sy, sz]);
    add('Roof_Edge_01', left, 0, spec.run, 0, [sx, sy * 0.8, skirt]);
    // North slope: turned half round, its pivot is at its own eave.
    add('Roof_01', left + step, 0, -spec.run, 180, [sx, sy, sz]);
    add('Roof_Edge_01', left + step, 0, -spec.run, 180, [sx, sy * 0.8, skirt]);
    add('Roof_Trim_Top_01', left, spec.rise - 0.02, 0, 0, [sx, 1, 1.3]);
  }
  const closed = spec.ends ?? [true, true];
  for (const [end, shut] of [
    [x0, closed[0]],
    [-x0, closed[1]],
  ] as const) {
    if (!shut) continue;
    for (const side of [1, -1]) {
      const z = side * spec.run;
      const quarter = side === 1 ? 0 : 180;
      parts.push(
        piece(
          'Roof_End_02_Alt_01',
          place(spec.at, turn, end, 0, z),
          turn + quarter,
          [1, (sy * SLOPE_RISE) / END_RISE, sz],
        ),
        piece(
          'Roof_Edge_Trim_End_01',
          place(spec.at, turn, end, 0, z),
          turn + quarter,
          [1, sy * 0.8, skirt],
          tint,
        ),
      );
    }
  }
  return parts;
}
