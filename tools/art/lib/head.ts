/**
 * A head for the pack's villager, whose own is a box of 108 triangles with a
 * flat front and a jaw as wide as its skull. This one has a man's lean face:
 * clearly taller than it is wide, a heavy brow over hollows for the eyes,
 * high cheekbones, and a jaw that tapers from them to the chin and rises to
 * its corner under the ear. The skull keeps the pack's height and depth and
 * is a fifth narrower, as a man's is: what the pack made for its own head
 * is drawn in to this one (`squeeze` on an item, `narrow` in headwear.ts).
 *
 * It is made in the pose the body was bound in, in metres, facing +z, at the
 * size dress.ts makes a head (HEAD), and goes with the head's bone alone. Its
 * short neck stands over the top of the pack's, which is left as it was.
 */
import * as THREE from 'three';
import {under} from './bodyShape.ts';
import type {Point, Sheet, Weights} from './cloth.ts';

const {lerp, smoothstep} = THREE.MathUtils;

/** The line through the head that its rings are laid round. */
const AXIS = -0.008;

/** One ring round the head. It is higher at the sides and the back than at
 * the front, as a jaw is; `square` is 2 for an ellipse and more for a ring
 * with corners to it. */
interface Ring {
  y: readonly [front: number, side: number, back: number];
  wide: number;
  front: number;
  back: number;
  square: number;
}

const ring = (
  front: number,
  side: number,
  back: number,
  wide: number,
  to: number,
  from: number,
  square: number,
): Ring => ({y: [front, side, back], wide, front: to, back: from, square});

/** From the neck up to the crown. They are closest where the face turns
 * most, at the eyes and the mouth, for what face.ts lays there to lie flat
 * on them. */
const RINGS: readonly Ring[] = [
  // The neck, round the top of the pack's, and the underside of the jaw.
  ring(1.496, 1.505, 1.515, 0.078, 0.066, -0.09, 2.2),
  ring(1.511, 1.544, 1.54, 0.078, 0.086, -0.097, 2.2),
  // The chin, and the edge of the jaw rising from it to its corner under
  // the ear.
  ring(1.518, 1.562, 1.565, 0.0755, 0.119, -0.105, 2),
  ring(1.531, 1.58, 1.585, 0.081, 0.13, -0.111, 2),
  ring(1.549, 1.598, 1.605, 0.0855, 0.133, -0.116, 2.05),
  ring(1.564, 1.612, 1.622, 0.0883, 0.134, -0.12, 2.1),
  // The mouth, and up the cheeks.
  ring(1.576, 1.624, 1.634, 0.091, 0.135, -0.123, 2.1),
  ring(1.589, 1.634, 1.645, 0.0928, 0.136, -0.126, 2.1),
  ring(1.61, 1.648, 1.662, 0.0955, 0.137, -0.13, 2.15),
  ring(1.634, 1.663, 1.682, 0.0983, 0.136, -0.133, 2.2),
  // The eyes, and the brow.
  ring(1.653, 1.677, 1.7, 0.1001, 0.134, -0.135, 2.25),
  ring(1.662, 1.686, 1.71, 0.101, 0.133, -0.136, 2.3),
  ring(1.67, 1.694, 1.72, 0.1028, 0.132, -0.136, 2.3),
  ring(1.678, 1.702, 1.729, 0.1042, 0.132, -0.136, 2.35),
  ring(1.689, 1.712, 1.739, 0.1056, 0.132, -0.136, 2.4),
  ring(1.704, 1.725, 1.75, 0.1074, 0.132, -0.134, 2.5),
  // The skull.
  ring(1.73, 1.744, 1.766, 0.1083, 0.127, -0.13, 2.5),
  ring(1.755, 1.766, 1.782, 0.1001, 0.115, -0.119, 2.3),
  ring(1.782, 1.789, 1.799, 0.081, 0.091, -0.098, 2.1),
  ring(1.803, 1.806, 1.811, 0.051, 0.054, -0.066, 2),
];
const CROWN = new THREE.Vector3(0, 1.818, -0.03);

/** Where a ring's points are. Over the face they stand at even steps
 * across it, as parts of the ring's width, so that they run straight up the
 * face from ring to ring. */
const ACROSS = [0, 0.1, 0.2, 0.3, 0.39, 0.49, 0.6, 0.71];
/** Round the side and the back they are at angles, in degrees from the
 * front, and further apart. */
const TURNS = [57, 68, 79, 90, 108, 130, 155, 180];

const bump = (v: number, at: number, wide: number): number =>
  Math.exp(-(((v - at) / wide) ** 2));

/** How far the face stands out of its rings, or lies back in them. */
function relief(x: number, y: number): number {
  const side = Math.abs(x);
  return (
    // A heavy brow, strongest over the eyes.
    0.007 *
      bump(y, 1.692, 0.015) *
      lerp(0.45, 1, smoothstep(side, 0, 0.027)) *
      under(side, 0.088, 0.058) -
    // The hollows the eyes lie in.
    0.011 * bump(side, 0.044, 0.023) * bump(y, 1.67, 0.014) +
    // The root of the nose, which is low, and the cheekbones, which are
    // high and wide, with the cheeks drawn in under them.
    0.003 * bump(x, 0, 0.017) * bump(y, 1.65, 0.035) +
    0.009 * bump(side, 0.069, 0.022) * bump(y, 1.641, 0.018) -
    0.006 * bump(side, 0.057, 0.022) * bump(y, 1.598, 0.024) +
    // The mouth standing forward, the dip under the lower lip, and the
    // chin.
    0.004 * bump(x, 0, 0.034) * bump(y, 1.579, 0.02) -
    0.004 * bump(x, 0, 0.026) * bump(y, 1.56, 0.008) +
    0.008 * bump(x, 0, 0.034) * bump(y, 1.537, 0.015)
  );
}

/** The place on a ring of its point `i`, on the left of the head. */
function place(of: Ring, i: number): THREE.Vector3 {
  const [front, side, back] = of.y;
  const bend = (v: number): number =>
    Math.sign(v) * Math.abs(v) ** (2 / of.square);
  // Level over the middle of the face, and rising from there to the ear:
  // under the face that is the jaw, from the chin to its corner.
  const rise = (across: number): number =>
    front + (side - front) * smoothstep(across, 0.25, 1);
  let [x, y, z] = [0, front, 0];
  if (i < ACROSS.length) {
    const u = ACROSS[i]!;
    x = of.wide * u;
    y = rise(u);
    z = AXIS + (of.front - AXIS) * (1 - u ** of.square) ** (1 / of.square);
  } else {
    const a = (TURNS[i - ACROSS.length]! * Math.PI) / 180;
    const [s, c] = [Math.sin(a), Math.cos(a)];
    x = of.wide * bend(s);
    y = c > 0 ? rise(bend(s)) : side + (back - side) * (-c) ** 1.5;
    z = AXIS + (c > 0 ? of.front - AXIS : AXIS - of.back) * bend(c);
  }
  return new THREE.Vector3(x, y, z + relief(x, y) * smoothstep(z, 0.03, 0.09));
}

/** How much of a place on the head is under cropped hair: the skull down to
 * the brow, and the back of the head down to the nape. */
function cropped(at: THREE.Vector3): number {
  return Math.max(
    smoothstep(at.y, 1.722, 1.748),
    under(at.z, 0.02, -0.02) * smoothstep(at.y, 1.565, 1.6),
  );
}

/**
 * Lays the head on `sheet`, painted by `skinAt`, which is told how much of a
 * place is under hair. Returns its triangles, for what is laid on the face.
 */
export function head(
  sheet: Sheet,
  weights: Weights,
  skinAt: (at: THREE.Vector3, hair: number) => THREE.Color,
): THREE.Vector3[][] {
  const made: THREE.Vector3[][] = [];
  const point = (at: THREE.Vector3, k = 1, hair = cropped(at)): Point => ({
    at,
    colour: skinAt(at, hair).multiplyScalar(k),
    weights,
  });
  const inside = new THREE.Vector3(0, 1.62, AXIS);
  const normal = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  /** A triangle, turned to be seen from the side away from `from`. */
  const triangle = (a: Point, b: Point, c: Point, from = inside): void => {
    normal.crossVectors(ab.subVectors(b.at, a.at), ac.subVectors(c.at, a.at));
    // Two corners at one place, where a ring meets the middle of the head.
    if (normal.lengthSq() < 1e-16) return;
    const out = normal.dot(
      ab.copy(a.at).add(b.at).add(c.at).divideScalar(3).sub(from),
    );
    if (out > 0) sheet.triangle(a, b, c);
    else sheet.triangle(a, c, b);
    made.push([a.at, b.at, c.at]);
  };

  // Each ring goes round by the left of the head and back by the right.
  const half = ACROSS.length + TURNS.length;
  const rings = RINGS.map(of => {
    const left = Array.from({length: half}, (_, i) => place(of, i));
    const right = left
      .slice(1, -1)
      .map(at => new THREE.Vector3(-at.x, at.y, at.z))
      .toReversed();
    return [...left, ...right].map(at => point(at));
  });
  const n = rings[0]!.length;
  for (let r = 0; r + 1 < rings.length; r++) {
    const [low, high] = [rings[r]!, rings[r + 1]!];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Cut each quad the way that mirrors across the face.
      if (i < half - 1) {
        triangle(low[i]!, low[j]!, high[j]!);
        triangle(low[i]!, high[j]!, high[i]!);
      } else {
        triangle(low[j]!, high[j]!, high[i]!);
        triangle(low[j]!, high[i]!, low[i]!);
      }
    }
  }
  const top = rings[rings.length - 1]!;
  const crown = point(CROWN);
  for (let i = 0; i < n; i++) triangle(top[i]!, top[(i + 1) % n]!, crown);

  // The ears: a shell that stands off the head behind the jaw's hinge, dark
  // in its hollow.
  for (const side of [-1, 1]) {
    const at = (x: number, y: number, z: number, k = 1): Point =>
      point(new THREE.Vector3(side * x, y, z), k, 0);
    const tone = (k: number, ...places: [number, number, number][]): Point[] =>
      places.map(([x, y, z]) => at(x, y, z, k));
    // Where it joins the head, from its top by the flap over its opening to
    // the lobe.
    const [top, flap, lobe] = tone(
      1,
      [0.099, 1.69, 0.004],
      [0.1, 1.658, 0.008],
      [0.091, 1.626, 0.006],
    ) as [Point, Point, Point];
    const rim = tone(
      1.02,
      [0.108, 1.699, -0.012],
      [0.117, 1.695, -0.032],
      [0.121, 1.677, -0.046],
      [0.119, 1.653, -0.047],
      [0.111, 1.632, -0.036],
      [0.101, 1.618, -0.018],
    );
    // The fold inside the rim, and the hollow it stands round.
    const fold = tone(
      0.84,
      [0.104, 1.687, -0.012],
      [0.108, 1.68, -0.03],
      [0.11, 1.658, -0.034],
      [0.104, 1.638, -0.024],
    );
    const hollow = at(0.096, 1.658, -0.013, 0.5);
    const behind = tone(0.7, [0.1, 1.69, -0.044], [0.096, 1.63, -0.04]);
    // Seen from in front and beside, then from behind.
    const within = new THREE.Vector3(side * 0.09, 1.658, -0.07);
    const band: [Point, Point, Point][] = [
      [top, rim[0]!, fold[0]!],
      [rim[0]!, rim[1]!, fold[0]!],
      [rim[1]!, fold[1]!, fold[0]!],
      [rim[1]!, rim[2]!, fold[1]!],
      [rim[2]!, fold[2]!, fold[1]!],
      [rim[2]!, rim[3]!, fold[2]!],
      [rim[3]!, fold[3]!, fold[2]!],
      [rim[3]!, rim[4]!, fold[3]!],
      [rim[4]!, rim[5]!, fold[3]!],
      [rim[5]!, lobe, fold[3]!],
    ];
    for (const [a, b, c] of band) triangle(a, b, c, within);
    const round = [top, ...fold, lobe, flap, top];
    for (let i = 0; i + 1 < round.length; i++) {
      triangle(hollow, round[i]!, round[i + 1]!, within);
    }
    const ahead = new THREE.Vector3(side * 0.15, 1.658, 0.03);
    for (let i = 0; i + 1 < rim.length; i++) {
      triangle(rim[i]!, rim[i + 1]!, behind[i < 3 ? 0 : 1]!, ahead);
    }
    triangle(rim[3]!, behind[1]!, behind[0]!, ahead);
  }
  return made;
}
