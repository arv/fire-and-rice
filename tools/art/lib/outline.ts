/** Plots and channels drawn freehand: smooth closed lines through a few
 * points, and how far a spot is from one. Metres, about a building's middle,
 * x to the east and z to the south. */

export type Point = readonly [number, number];
export type Outline = readonly Point[];

/** A smooth line through the points, closed or not (Catmull-Rom). */
export function smoothLine(points: readonly Point[], closed: boolean): Point[] {
  const steps = 6;
  const n = points.length;
  const at = (i: number): Point =>
    closed ? points[(i + n) % n]! : points[Math.min(n - 1, Math.max(0, i))]!;
  const out: Point[] = [];
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const on = (j: 0 | 1): number =>
        0.5 *
        (2 * b[j] +
          (c[j] - a[j]) * t +
          (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
          (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([on(0), on(1)]);
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

/** How far a spot is from a line. */
export function fromLine(
  x: number,
  z: number,
  line: readonly Point[],
  closed = false,
): number {
  let best = Infinity;
  for (let i = closed ? 0 : 1; i < line.length; i++) {
    const [ax, az] = line[i === 0 ? line.length - 1 : i - 1]!;
    const [bx, bz] = line[i]!;
    const dx = bx - ax;
    const dz = bz - az;
    const along = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
    const t = Math.min(1, Math.max(0, along));
    best = Math.min(best, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
  }
  return Math.sqrt(best);
}

/** How far a spot is from an outline: below 0 inside it. */
export function fromOutline(x: number, z: number, outline: Outline): number {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, az] = outline[i]!;
    const [bx, bz] = outline[j]!;
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) {
      inside = !inside;
    }
  }
  const d = fromLine(x, z, outline, true);
  return inside ? -d : d;
}

/** West, east, north and south of an outline. */
export function boundsOf(
  outline: Outline,
): readonly [number, number, number, number] {
  const xs = outline.map(p => p[0]);
  const zs = outline.map(p => p[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
}

/** Rows that bend together, as a plot is planted along its bank: about a
 * middle, the way they run (0 is north to south, turned as a building is)
 * and how much they bow. */
export interface Rows {
  x: number;
  z: number;
  turn: number;
  bow: number;
}

/** The place `across` the rows and `along` them. */
export function onRows(rows: Rows, across: number, along: number): Point {
  const a = across + rows.bow * along * along;
  const c = Math.cos(rows.turn);
  const s = Math.sin(rows.turn);
  return [rows.x + a * c + along * s, rows.z - a * s + along * c];
}
