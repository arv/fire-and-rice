/**
 * A face for the villager's head (head.ts): a nose, brows, eyes set under
 * them, lips, and a moustache or a beard for some. All of it lies on the head
 * as it is, in the pose the body was bound in, in metres, facing +z.
 */
import * as THREE from 'three';
import type {Point, Sheet, Weights} from './cloth.ts';

const {clamp, lerp} = THREE.MathUtils;

export type Beard = 'none' | 'moustache' | 'chin' | 'full';

/** What a place on the face is painted with: a colour, or the skin's own
 * there with so much of a colour worked into it. */
type Paint = THREE.Color | {into: THREE.Color; by: number};

/** The skin as it is. */
const SKIN: Paint = {into: new THREE.Color(), by: 0};

function paint(of: Paint, skin: THREE.Color): THREE.Color {
  return of instanceof THREE.Color ? of : skin.lerp(of.into, of.by);
}

/** How far forward something is at a place on the face. */
type Surface = (x: number, y: number) => number;

/** A lid's edge, from the nose to the temple. */
type Lid = readonly (readonly [x: number, y: number, out: number])[];

/** Places on the face, each with its own paint if it has one. */
type Flat = readonly (readonly [
  x: number,
  y: number,
  out: number,
  of?: Paint,
])[];

/** How far forward the head's surface is at a place on the face. */
function surfaceOf(head: readonly (readonly THREE.Vector3[])[]): Surface {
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
    // Everything on the face is placed by this, so a place that is off the
    // head is a fit gone wrong: better none of it than a spike before a cheek.
    if (!(front > 0)) {
      throw new Error(`The face has a place off the head, at ${x}, ${y}`);
    }
    return front;
  };
}

export function face(
  sheet: Sheet,
  head: readonly (readonly THREE.Vector3[])[],
  wears: {skin: number; hair: number; beard: Beard; mask: number},
  weights: Weights,
  /** The skin's own colour at a place on the head, which the face's soft
   * edges run out into. */
  skinAt: (at: THREE.Vector3) => THREE.Color,
): void {
  const surface = surfaceOf(head);
  const colour = (hex: number, k = 1): THREE.Color =>
    new THREE.Color(hex).multiplyScalar(k);
  const point = (
    x: number,
    y: number,
    out: number,
    of: Paint,
    on: Surface = surface,
  ): Point => {
    const at = new THREE.Vector3(x, y, on(x, y) + out);
    return {at, colour: paint(of, skinAt(at)), weights};
  };
  /** A patch lying on the face: its upper edge and its lower, left to right
   * as one looks at it, each in its own paint. */
  const patch = (
    upper: Flat,
    lower: Flat,
    above: Paint,
    below: Paint = above,
    on: Surface = surface,
  ): void => {
    const edge = (flat: Flat, of: Paint): Point[] =>
      flat.map(([x, y, out, own]) => point(x, y, out, own ?? of, on));
    const [high, low] = [edge(upper, above), edge(lower, below)];
    for (let i = 0; i + 1 < high.length; i++) {
      sheet.quad(low[i]!, low[i + 1]!, high[i + 1]!, high[i]!);
    }
  };
  /** The same on both sides of the face. */
  const both = (
    upper: Flat,
    lower: Flat,
    above: Paint,
    below: Paint = above,
    on: Surface = surface,
  ): void => {
    patch(upper, lower, above, below, on);
    const other = (edge: Flat): Flat =>
      edge.toReversed().map(([x, y, out, own]) => [-x, y, out, own] as const);
    patch(other(upper), other(lower), above, below, on);
  };

  const {skin, hair} = wears;
  // The eye: long and narrow under a heavy lid, its outer corner a little
  // the higher, with a dark iris that the upper lid cuts across.
  const lids: Record<'upper' | 'lower', Lid> = {
    upper: [
      [0.0225, 1.6658, 0.004],
      [0.031, 1.6718, 0.004],
      [0.042, 1.6738, 0.004],
      [0.053, 1.6736, 0.004],
      [0.0635, 1.67, 0.004],
    ],
    lower: [
      [0.0225, 1.6658, 0.004],
      [0.031, 1.6642, 0.004],
      [0.042, 1.6632, 0.004],
      [0.053, 1.6642, 0.004],
      [0.0635, 1.67, 0.004],
    ],
  };
  // The eye lies in a hollow, which its white goes straight across: what is
  // on the eye lies on the white, not down in the hollow.
  const eye: Surface = (x, y) => {
    const side = Math.abs(x);
    const {upper, lower} = lids;
    let i = 0;
    while (i + 2 < upper.length && side > upper[i + 1]![0]) i++;
    const t = clamp(
      (side - upper[i]![0]) / (upper[i + 1]![0] - upper[i]![0]),
      0,
      1,
    );
    const along = (lid: Lid): [y: number, z: number] => {
      const [a, b] = [lid[i]!, lid[i + 1]!];
      const z = (p: Lid[number]): number =>
        surface(Math.sign(x) * p[0], p[1]) + p[2];
      return [lerp(a[1], b[1], t), lerp(z(a), z(b), t)];
    };
    const [high, low] = [along(upper), along(lower)];
    const up = clamp((y - low[0]) / (high[0] - low[0] || 1), 0, 1);
    return lerp(low[1], high[1], up);
  };
  both(lids.upper, lids.lower, colour(0x857a6e), colour(0xb6ab9b));
  both(
    [
      [0.0362, 1.6685, 0.0012],
      [0.0388, 1.6736, 0.0012],
      [0.0462, 1.6738, 0.0012],
      [0.0488, 1.6685, 0.0012],
    ],
    [
      [0.0362, 1.6685, 0.0012],
      [0.0388, 1.6636, 0.0012],
      [0.0462, 1.6634, 0.0012],
      [0.0488, 1.6685, 0.0012],
    ],
    colour(0x140d09),
    colour(0x38231a),
    eye,
  );
  // The upper lid: its dark edge, and the heavy fold of skin over it, which
  // comes down lowest at the nose.
  both(
    [
      [0.021, 1.6668, 0.0025],
      [0.031, 1.6736, 0.0025],
      [0.042, 1.6758, 0.0025],
      [0.053, 1.6756, 0.0025],
      [0.066, 1.6722, 0.0025],
    ],
    [
      [0.0215, 1.6652, 0.0025],
      [0.031, 1.6714, 0.0025],
      [0.042, 1.6733, 0.0025],
      [0.053, 1.6731, 0.0025],
      [0.065, 1.6702, 0.0025],
    ],
    colour(0x2a1c15),
    colour(0x18100c),
    eye,
  );
  const lid: Paint = {into: colour(skin, 0.72), by: 0.45};
  const overhung: Paint = {into: colour(skin, 0.55), by: 0.35};
  both(
    [
      [0.02, 1.67, 0.001, SKIN],
      [0.031, 1.6788, 0.0012, overhung],
      [0.042, 1.6812, 0.0015, overhung],
      [0.054, 1.6808, 0.0012, overhung],
      [0.068, 1.6765, 0.001, SKIN],
    ],
    [
      [0.021, 1.6668, 0.0045],
      [0.031, 1.6736, 0.0055],
      [0.042, 1.6758, 0.0058],
      [0.053, 1.6756, 0.0055],
      [0.066, 1.6722, 0.005],
    ],
    lid,
  );

  // The brow: straight and low over the eye, lowest at the nose, thinning
  // to its tail. Its edges are soft: hair thinning out over skin. It lies
  // close on the bone under it, so it is laid in short steps.
  const brow = colour(skin, 0.42).lerp(
    colour(0x15100e).lerp(colour(hair), 0.2),
    0.86,
  );
  const thin = (by: number): Paint => ({into: brow, by});
  /** A line along the brow, from the nose to its tail: its height at five
   * places, and how much of the brow's colour its ends have. */
  const along = (
    from: number,
    heights: readonly number[],
    ends: readonly [number, number] = [1, 1],
  ): Flat => {
    const to = 0.079;
    const steps = 10;
    return Array.from({length: steps + 1}, (_, i) => {
      const t = i / steps;
      const at = t * (heights.length - 1);
      const k = Math.min(heights.length - 2, Math.floor(at));
      const y = lerp(heights[k]!, heights[k + 1]!, at - k);
      const x = lerp(from, to, t);
      if (i === 0) return [x, y, 0.002, thin(ends[0])] as const;
      if (i === steps) return [x, y, 0.0018, thin(ends[1])] as const;
      return [x, y, 0.0022] as const;
    });
  };
  const middle = along(
    0.0145,
    [1.6855, 1.6898, 1.6928, 1.6925, 1.6885],
    [0.9, 0.7],
  );
  both(
    along(0.014, [1.6888, 1.6942, 1.6968, 1.6952, 1.6892], [0.5, 0.5]),
    middle,
    thin(0.5),
    brow,
  );
  both(
    middle,
    along(0.0155, [1.6815, 1.6848, 1.6882, 1.6892, 1.6876], [0.7, 0.7]),
    brow,
    thin(0.7),
  );

  // The nose: low and narrow between the eyes, broad and round at its tip,
  // with wings beside that and its underside in shade. Each row is a height,
  // how wide it is there, how far it stands out, and how much of it is wing.
  const NOSE = [
    [1.683, 0.0085, 0.0005, 0],
    [1.671, 0.0085, 0.0015, 0],
    [1.658, 0.01, 0.0045, 0],
    [1.646, 0.0125, 0.009, 0.1],
    [1.635, 0.0165, 0.0145, 0.5],
    [1.626, 0.0205, 0.02, 0.9],
    [1.618, 0.0215, 0.021, 1],
    [1.612, 0.0205, 0.0155, 1],
    [1.607, 0.015, 0.004, 0.4],
  ] as const;
  const STEPS = [-1, -0.82, -0.6, -0.36, -0.16, 0, 0.16, 0.36, 0.6, 0.82, 1];
  const ruddy = colour(0xa8553a);
  sheet.rows(
    NOSE.toReversed().map(([y, wide, out, wing], row) =>
      STEPS.map(t => {
        const s = Math.abs(t);
        // A round ridge, and beside the tip a wing standing off the cheek.
        const ridge = Math.max(0, 1 - (s / lerp(1, 0.66, wing)) ** 2) ** 1.25;
        const lobe = 0.52 * wing * Math.max(0, 1 - ((s - 0.74) / 0.26) ** 2);
        const stands = out * (ridge + lobe * (1 - ridge));
        const made = point(t * wide, y, stands, SKIN);
        // Lit along its ridge, a little red at the tip, dark underneath and
        // in the nostrils.
        const below = row < 2 ? (row === 0 ? 0.62 : 0.82) : 1;
        const nostril =
          row === 1 ? Math.max(0, 1 - ((s - 0.5) / 0.28) ** 2) : 0;
        made.colour
          .lerp(ruddy, 0.1 * wing * ridge)
          .multiplyScalar(
            (1 + 0.05 * ridge * Math.min(1, out / 0.01)) *
              below *
              (1 - 0.6 * nostril),
          );
        return made;
      }),
    ),
  );

  // The lines from the nose's wings down past the mouth's corners.
  const worn: Paint = {into: colour(skin, 0.5), by: 0.3};
  const line = (x: number): Flat => [
    [0.024 + x, 1.619, 0.0015, SKIN],
    [0.031 + x, 1.601, 0.0015],
    [0.0355 + x, 1.586, 0.0015],
    [0.037 + x, 1.572, 0.0015, SKIN],
  ];
  both(line(0.0025), line(0), SKIN, worn);
  both(line(0), line(-0.0025), worn, SKIN);

  // The mouth: wide and shut hard, its corners turned down. Both lips are
  // full. The upper has a dip under the nose and is in shade; the lower
  // catches the light.
  const lip = colour(skin).lerp(colour(0x7a3a2e), 0.42).multiplyScalar(0.94);
  const shut = colour(0x2c1511);
  const corner = [0.031, 1.5772, 0.0015, {into: shut, by: 0.55}] as const;
  /** A line across the mouth: its height at the middle, a third of the way
   * out and two thirds, and how far it stands out. */
  const mouth = (
    middle: number,
    near: number,
    far: number,
    out: number,
  ): Flat => [
    [-corner[0], corner[1], corner[2], corner[3]],
    [-0.021, far, out - 0.0015],
    [-0.0085, near, out],
    [0, middle, out],
    [0.0085, near, out],
    [0.021, far, out - 0.0015],
    corner,
  ];
  const meet = mouth(1.5796, 1.58, 1.579, 0.0036);
  const parted = mouth(1.5784, 1.5788, 1.578, 0.0034);
  const upper = mouth(1.5834, 1.5842, 1.582, 0.0046);
  const full = mouth(1.5728, 1.5732, 1.5748, 0.005);
  const shade = (k: number): THREE.Color => lip.clone().multiplyScalar(k);
  patch(
    mouth(1.5868, 1.5884, 1.5846, 0.003),
    upper,
    {into: lip, by: 0.5},
    shade(0.86),
  );
  patch(upper, meet, shade(0.86), shade(0.62));
  patch(meet, parted, shut);
  patch(parted, full, shade(0.8), shade(1.08));
  patch(full, mouth(1.5672, 1.568, 1.572, 0.0025), shade(1.08), {
    into: lip,
    by: 0.4,
  });
  if (wears.mask) {
    // A cloth tied over the nose and mouth, round to the cheeks.
    const across = [-1, -0.82, -0.55, -0.25, 0, 0.25, 0.55, 0.82, 1];
    const edge = (y: number, wide: number, out: number, k: number): Point[] =>
      across.map(s =>
        point(
          s * wide,
          y,
          0.006 + out * (1 - s * s),
          colour(wears.mask, k * (1 - 0.18 * s * s)),
        ),
      );
    sheet.rows([
      edge(1.546, 0.064, 0.006, 0.62),
      edge(1.574, 0.075, 0.02, 0.86),
      edge(1.63, 0.082, 0.04, 1.04),
      edge(1.65, 0.084, 0.016, 1.1),
    ]);
  }
  const {beard} = wears;
  if (beard === 'moustache' || beard === 'full') {
    both(
      [
        [0, 1.603, 0.01],
        [0.026, 1.598, 0.009],
        [0.047, 1.578, 0.003],
      ],
      [
        [0, 1.59, 0.009],
        [0.026, 1.585, 0.008],
        [0.046, 1.566, 0.003],
      ],
      colour(hair, 1.15),
    );
  }
  if (beard === 'chin' || beard === 'full') {
    // It comes to a blunt point under the chin.
    const long = beard === 'full' ? 0.05 : 0.034;
    const wide = beard === 'full' ? 0.05 : 0.028;
    const steps = [-1, -0.5, 0, 0.5, 1];
    const rows = [
      steps.map(s =>
        point(s * wide, 1.571 - 0.004 * (1 - s * s), 0.004, colour(hair, 1.25)),
      ),
      steps.map(s => {
        const at = point(s * wide * 0.8, 1.553, 0, colour(hair, 1));
        at.at.z = surface(0, 1.565) + 0.014 - 0.02 * s * s;
        return at;
      }),
      steps.map(s => {
        const at = point(s * wide * 0.4, 1.553, 0, colour(hair, 0.8));
        at.at.y = 1.553 - long * (1 - 0.5 * s * s);
        at.at.z = surface(0, 1.565) + 0.006 - 0.012 * s * s;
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
