/**
 * A face for the pack's villager, whose own is a blank block with two bars
 * across it: a nose, brows, eyes set under them, a mouth, and a moustache or
 * a beard for some. All of it lies on the head as it is, in the pose the body
 * was bound in, in metres, facing +z.
 */
import * as THREE from 'three';
import type {Point, Sheet, Weights} from './cloth.ts';

export type Beard = 'none' | 'moustache' | 'chin' | 'full';

type Flat = readonly (readonly [x: number, y: number, out: number])[];

/** How far forward the head's surface is at a place on the face. */
function surfaceOf(
  head: readonly (readonly THREE.Vector3[])[],
): (x: number, y: number) => number {
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  const hit = new THREE.Vector3();
  return (x, y) => {
    ray.origin.set(x, y, 1);
    let front = -Infinity;
    for (const [a, b, c] of head) {
      if (ray.intersectTriangle(a!, b!, c!, false, hit)) {
        front = Math.max(front, hit.z);
      }
    }
    return front > 0 ? front : 0.09;
  };
}

export function face(
  sheet: Sheet,
  head: readonly (readonly THREE.Vector3[])[],
  wears: {skin: number; hair: number; beard: Beard; mask: number},
  weights: Weights,
): void {
  const surface = surfaceOf(head);
  const colour = (hex: number, k = 1): THREE.Color =>
    new THREE.Color(hex).multiplyScalar(k);
  const point = (
    x: number,
    y: number,
    out: number,
    of: THREE.Color,
  ): Point => ({
    at: new THREE.Vector3(x, y, surface(x, y) + out),
    colour: of,
    weights,
  });
  /** A patch lying on the face: its upper edge and its lower, left to right
   * as one looks at it. */
  const patch = (upper: Flat, lower: Flat, of: THREE.Color): void => {
    for (let i = 0; i + 1 < upper.length; i++) {
      const [a, b, c, d] = [lower[i]!, lower[i + 1]!, upper[i + 1]!, upper[i]!];
      const corners = [a, b, c, d].map(([x, y, out]) => point(x, y, out, of));
      sheet.triangle(corners[0]!, corners[1]!, corners[2]!);
      sheet.triangle(corners[0]!, corners[2]!, corners[3]!);
    }
  };
  /** The same on both sides of the face. */
  const both = (upper: Flat, lower: Flat, of: THREE.Color): void => {
    patch(upper, lower, of);
    const other = (edge: Flat): Flat =>
      edge.toReversed().map(([x, y, out]) => [-x, y, out] as const);
    patch(other(upper), other(lower), of);
  };

  const {skin, hair} = wears;
  // The hollow the eye lies in, the eye, and the brow over it.
  both(
    [
      [0.016, 1.694, 0.002],
      [0.046, 1.7, 0.002],
      [0.08, 1.692, 0.002],
    ],
    [
      [0.018, 1.664, 0.002],
      [0.046, 1.657, 0.002],
      [0.076, 1.666, 0.002],
    ],
    colour(skin, 0.6),
  );
  both(
    [
      [0.026, 1.677, 0.004],
      [0.046, 1.686, 0.005],
      [0.07, 1.681, 0.004],
    ],
    [
      [0.026, 1.673, 0.004],
      [0.046, 1.668, 0.005],
      [0.07, 1.675, 0.004],
    ],
    colour(0x140d0a),
  );
  both(
    [
      [0.014, 1.705, 0.013],
      [0.05, 1.717, 0.014],
      [0.088, 1.703, 0.006],
    ],
    [
      [0.016, 1.693, 0.009],
      [0.05, 1.7, 0.01],
      [0.088, 1.697, 0.004],
    ],
    colour(0x1d1613),
  );

  // The nose: a ridge down to its tip, and its underside.
  const bridge = point(0, 1.694, 0.008, colour(skin, 1.05));
  const tip = point(0, 1.643, 0.032, colour(skin, 1.12));
  const under = point(0, 1.632, 0.004, colour(skin, 0.5));
  for (const side of [-1, 1]) {
    const root = point(side * 0.013, 1.69, 0, colour(skin, 0.8));
    const wing = point(side * 0.023, 1.638, 0.002, colour(skin, 0.74));
    const turn = (a: Point, b: Point, c: Point): void =>
      side > 0 ? sheet.triangle(a, b, c) : sheet.triangle(a, c, b);
    turn(bridge, tip, wing);
    turn(bridge, wing, root);
    turn(tip, under, wing);
  }

  // The mouth.
  patch(
    [
      [-0.03, 1.611, 0.002],
      [0, 1.615, 0.004],
      [0.03, 1.611, 0.002],
    ],
    [
      [-0.03, 1.608, 0.002],
      [0, 1.606, 0.004],
      [0.03, 1.608, 0.002],
    ],
    colour(0x5a2a20),
  );
  if (wears.mask) {
    // A cloth tied over the nose and mouth.
    const across = [-1, -0.75, -0.4, 0, 0.4, 0.75, 1];
    const edge = (y: number, out: number, k: number): Point[] =>
      across.map(s =>
        point(s * 0.112, y, 0.008 + out * (1 - s * s), colour(wears.mask, k)),
      );
    sheet.rows(
      [
        edge(1.572, 0.004, 0.6),
        edge(1.6, 0.022, 0.85),
        edge(1.64, 0.036, 1.05),
        edge(1.662, 0.016, 1.1),
      ].toReversed(),
    );
  }
  const {beard} = wears;
  if (beard === 'moustache' || beard === 'full') {
    both(
      [
        [0, 1.63, 0.01],
        [0.026, 1.624, 0.009],
        [0.048, 1.606, 0.003],
      ],
      [
        [0, 1.617, 0.009],
        [0.026, 1.611, 0.008],
        [0.047, 1.594, 0.003],
      ],
      colour(hair, 1.15),
    );
  }
  if (beard === 'chin' || beard === 'full') {
    // It comes to a blunt point under the chin.
    const long = beard === 'full' ? 0.05 : 0.034;
    const wide = beard === 'full' ? 0.062 : 0.032;
    const steps = [-1, -0.5, 0, 0.5, 1];
    const rows = [
      steps.map(s =>
        point(s * wide, 1.6 - 0.004 * (1 - s * s), 0.004, colour(hair, 1.25)),
      ),
      steps.map(s => {
        const at = point(s * wide * 0.8, 1.578, 0, colour(hair, 1));
        at.at.z = surface(0, 1.59) + 0.014 - 0.02 * s * s;
        return at;
      }),
      steps.map(s => {
        const at = point(s * wide * 0.4, 1.578, 0, colour(hair, 0.8));
        at.at.y = 1.578 - long * (1 - 0.5 * s * s);
        at.at.z = surface(0, 1.59) + 0.006 - 0.012 * s * s;
        return at;
      }),
    ];
    for (let r = 0; r < 2; r++) {
      for (let i = 0; i < 4; i++) {
        const [a, b, c, d] = [
          rows[r + 1]![i]!,
          rows[r + 1]![i + 1]!,
          rows[r]![i + 1]!,
          rows[r]![i]!,
        ];
        sheet.triangle(a, b, c);
        sheet.triangle(a, c, d);
        // And its inside, seen from the side.
        sheet.triangle(a, c, b);
        sheet.triangle(a, d, c);
      }
    }
  }
}
