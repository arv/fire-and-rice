/**
 * One solid piece from several overlapping paths: their union, with every
 * corner rounded, and the pale line that runs just inside its edge. A blade
 * and its head, or the seal, the chosen category and the thread, are each
 * one such piece, so no seam shows where the parts meet.
 *
 * Polygon clipping is clipper-lib's. The paths are only M, L, Z and arcs
 * about the hub (shape.ts).
 */
import ClipperLib from 'clipper-lib';

/** Clipper works in whole numbers: a hundredth of a unit each. */
const SCALE = 100;
/** How far a flattened arc may stray from the true one. */
const SAG = 0.03;
const CORNER = 5;
const INSET = 4.1;
const INSET_CORNER = 2.5;

type Paths = ClipperLib.Paths;

function flatten(d: string): ClipperLib.Path {
  const out: ClipperLib.Path = [];
  let x = 0;
  let y = 0;
  const put = (px: number, py: number): void => {
    x = px;
    y = py;
    out.push({X: Math.round(px * SCALE), Y: Math.round(py * SCALE)});
  };
  for (const [, op, rest] of d.matchAll(/([MLA])([^MLAZ]*)/g)) {
    const n = rest!.trim().split(/[ ,]+/).map(Number);
    if (op !== 'A') {
      put(n[0]!, n[1]!);
      continue;
    }
    const r = n[0]!;
    const from = Math.atan2(y, x);
    const turn = 2 * Math.PI;
    let sweep = (((Math.atan2(n[6]!, n[5]!) - from) % turn) + turn) % turn;
    if (!n[4]) sweep -= turn;
    // Two ends that all but coincide are no arc, whichever way it is said
    // to go round.
    if (Math.abs(sweep) > Math.PI + 0.01) sweep = 0;
    const steps = Math.max(
      1,
      Math.ceil(Math.abs(sweep) / (2 * Math.acos(1 - SAG / r))),
    );
    for (let i = 1; i < steps; i++) {
      const a = from + (sweep * i) / steps;
      put(r * Math.cos(a), r * Math.sin(a));
    }
    put(n[5]!, n[6]!);
  }
  if (!ClipperLib.Clipper.Orientation(out)) out.reverse();
  return out;
}

function offset(paths: Paths, by: number, round: boolean): Paths {
  const co = new ClipperLib.ClipperOffset(4, 15);
  const out: Paths = [];
  co.AddPaths(
    paths,
    round ? ClipperLib.JoinType.jtRound : ClipperLib.JoinType.jtMiter,
    ClipperLib.EndType.etClosedPolygon,
  );
  co.Execute(out, by * SCALE);
  return out;
}

/** Every corner, those that point in as well as out, rounded to `r`. */
const rounded = (paths: Paths, r: number): Paths =>
  offset(offset(offset(paths, -r, false), 2 * r, true), -r, true);

const pathData = (paths: Paths): string =>
  paths
    .map(
      p =>
        `M${p.map(q => `${(q.X / SCALE).toFixed(2)} ${(q.Y / SCALE).toFixed(2)}`).join('L')}Z`,
    )
    .join('');

export interface Outline {
  /** The piece's edge. */
  edge: string;
  /** The line inside it. It follows the rounded edge, so a sliver the
   * rounding takes away leaves no trace. */
  inner: string;
}

/** Pieces at rest are asked for again every frame: only one that moves is
 * worked out anew. */
const cache = new Map<string, Outline>();
const CACHE_SIZE = 600;

export function outline(parts: readonly string[]): Outline {
  const key = parts.join('|');
  const known = cache.get(key);
  if (known) return known;
  if (cache.size > CACHE_SIZE) cache.clear();
  const clipper = new ClipperLib.Clipper();
  const union: Paths = [];
  clipper.AddPaths(parts.map(flatten), ClipperLib.PolyType.ptSubject, true);
  clipper.Execute(
    ClipperLib.ClipType.ctUnion,
    union,
    ClipperLib.PolyFillType.pftNonZero,
    ClipperLib.PolyFillType.pftNonZero,
  );
  const edge = rounded(union, CORNER);
  const made = {
    edge: pathData(edge),
    inner: pathData(rounded(offset(edge, -INSET, false), INSET_CORNER)),
  };
  cache.set(key, made);
  return made;
}
