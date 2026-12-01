/**
 * Where a spot of level ground shows on the screen, worked out from the
 * ground under the view's four corners (MatchView.viewCorners). A camera
 * maps the ground to the screen by a plane projective map, which four points
 * fix.
 */

export interface Point {
  x: number;
  y: number;
}

/** The screen's corners as shares of its width and height, in the order
 * viewCorners gives theirs. */
const SCREEN: readonly Point[] = [
  {x: 0, y: 0},
  {x: 1, y: 0},
  {x: 1, y: 1},
  {x: 0, y: 1},
];

/** Solve the square system whose rows end in their right-hand sides. */
function solve(rows: number[][]): number[] {
  const n = rows.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(rows[r]![col]!) > Math.abs(rows[pivot]![col]!)) pivot = r;
    }
    [rows[col], rows[pivot]] = [rows[pivot]!, rows[col]!];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = rows[r]![col]! / rows[col]![col]!;
      for (let c = col; c <= n; c++) rows[r]![c]! -= factor * rows[col]![c]!;
    }
  }
  return rows.map((row, i) => row[n]! / row[i]!);
}

/** A function from a ground point to shares of the view's width and
 * height. */
export function groundToScreen(
  corners: readonly Point[],
): (at: Point) => Point {
  const rows: number[][] = [];
  corners.forEach(({x, y}, i) => {
    const {x: u, y: v} = SCREEN[i]!;
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  const [a, b, c, d, e, f, g, h] = solve(rows) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return ({x, y}) => {
    const w = g * x + h * y + 1;
    return {x: (a * x + b * y + c) / w, y: (d * x + e * y + f) / w};
  };
}
