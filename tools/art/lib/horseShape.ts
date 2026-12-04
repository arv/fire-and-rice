/**
 * The horse's shape and paint, made by code: a smooth body over a distance
 * field (surfaceNet.ts), skinned to horseRig.ts, with hooves, feathering,
 * ears, eyes, a standing mane, forelock and tail on it, all painted into its
 * vertices. One mesh, one material, in the three coats.
 */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BONE_NAMES,
  faceOf,
  HEAD_SIZE,
  JOINT,
  jointsOf,
  legBoneNames,
  LEGS,
  isFront,
  onFace,
  sideOf,
  type Vec,
} from './horseRig.ts';
import {normalAt, skinOver} from './surfaceNet.ts';

export const COATS = ['bay', 'black', 'dun'] as const;
export type Coat = (typeof COATS)[number];

/** A part of the body: a tapered capsule or an ellipsoid, and the bone that
 * moves it. */
interface Part {
  bone: string;
  /** How far it melts into what is there, in metres. */
  blend: number;
  distance: (x: number, y: number, z: number) => number;
}

/** `Math.hypot` of three, many times quicker: the field is asked millions of
 * times. */
const length3 = (x: number, y: number, z: number): number =>
  Math.sqrt(x * x + y * y + z * z);

/** A rounded cone from `a` to `b`; `wide` squeezes it from side to side. */
function limb(
  bone: string,
  a: Vec,
  b: Vec,
  from: number,
  to: number,
  blend = 0.05,
  wide = 1,
): Part {
  const d: Vec = [(b[0] - a[0]) / wide, b[1] - a[1], b[2] - a[2]];
  const length = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const thin = Math.min(1, wide);
  return {
    bone,
    blend,
    distance(x, y, z) {
      const px = (x - a[0]) / wide;
      const py = y - a[1];
      const pz = z - a[2];
      const t = Math.min(
        1,
        Math.max(0, (px * d[0] + py * d[1] + pz * d[2]) / length),
      );
      const r = from + (to - from) * t;
      return (length3(px - d[0] * t, py - d[1] * t, pz - d[2] * t) - r) * thin;
    },
  };
}

function ball(bone: string, c: Vec, r: Vec, blend = 0.07): Part {
  return {
    bone,
    blend,
    distance(x, y, z) {
      const px = (x - c[0]) / r[0];
      const py = (y - c[1]) / r[1];
      const pz = (z - c[2]) / r[2];
      const k0 = length3(px, py, pz);
      const k1 = length3(px / r[0], py / r[1], pz / r[2]);
      return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
    },
  };
}

/** A ball in the head, its size given across, down the face and out from
 * it. */
function skull(x: number, s: number, h: number, size: Vec, blend = 0.03): Part {
  const {distance} = ball('Head', [x, s, h], size, blend);
  return {
    bone: 'Head',
    blend,
    distance(px, py, pz) {
      const [ps, ph] = faceOf(py, pz);
      return distance(px / HEAD_SIZE, ps, ph) * HEAD_SIZE;
    },
  };
}

function parts(): Part[] {
  const out: Part[] = [
    // The barrel, deep and round, and the quarters behind it.
    ball('Body', [0, 1.13, -0.06], [0.33, 0.37, 0.55], 0.1),
    ball('Chest', [0, 1.14, 0.38], [0.29, 0.35, 0.32], 0.1),
    ball('Chest', [0, 1.02, 0.55], [0.2, 0.2, 0.17], 0.08),
    // Withers, the dip where the saddle lies, and the croup.
    limb('Chest', [0, 1.45, 0.36], [0, 1.4, 0.16], 0.11, 0.13, 0.09, 1.1),
    limb('Body', [0, 1.38, 0.18], [0, 1.37, -0.34], 0.145, 0.16, 0.09, 1.35),
    ball('Hips', [0, 1.29, -0.52], [0.31, 0.29, 0.34], 0.1),
    ball('Hips', [0, 1.42, -0.6], [0.22, 0.17, 0.24], 0.09),
    // The neck: thick at the root, its crest arched.
    limb('Neck1', [0, 1.2, 0.45], [0, 1.6, 0.76], 0.25, 0.16, 0.11, 0.78),
    limb('Neck2', [0, 1.6, 0.76], [0, 1.88, 0.95], 0.16, 0.1, 0.06, 0.74),
    limb('Neck1', [0, 1.47, 0.44], [0, 1.74, 0.62], 0.12, 0.11, 0.1, 0.6),
    limb('Neck2', [0, 1.74, 0.62], [0, 1.96, 0.93], 0.11, 0.07, 0.07, 0.65),
    // The throat, under the jaw.
    limb('Neck2', [0, 1.45, 0.74], [0, 1.72, 0.9], 0.11, 0.07, 0.06, 0.72),
    // The head: the skull, a broad flat brow, and the long bone of the nose.
    skull(0, 0.08, -0.03, [0.088, 0.12, 0.1], 0.05),
    skull(0, 0.17, 0.014, [0.088, 0.13, 0.055], 0.04),
    limb('Head', onFace(0, 0.2, 0), onFace(0, 0.5, -0.006), 0.078, 0.056, 0.04),
    // The lower jaw, from under the cheeks to the chin.
    limb(
      'Head',
      onFace(0, 0.26, -0.12),
      onFace(0, 0.53, -0.082),
      0.058,
      0.04,
      0.035,
    ),
    // The muzzle: nose, upper lip, and the chin under it.
    skull(0, 0.535, -0.012, [0.066, 0.07, 0.056], 0.03),
    skull(0, 0.59, -0.034, [0.05, 0.042, 0.042], 0.025),
    skull(0, 0.555, -0.098, [0.042, 0.048, 0.028], 0.014),
  ];
  for (const s of [1, -1]) {
    out.push(
      // The great round cheek, the ridge from the eye down the face, the brow
      // over the eye and the flare of the nostril.
      skull(0.044 * s, 0.195, -0.1, [0.05, 0.12, 0.108], 0.028),
      limb(
        'Head',
        onFace(0.08 * s, 0.2, -0.018),
        onFace(0.05 * s, 0.37, -0.022),
        0.029,
        0.016,
        0.022,
      ),
      skull(0.08 * s, 0.175, 0.022, [0.032, 0.058, 0.026], 0.02),
      skull(0.044 * s, 0.553, 0.012, [0.03, 0.042, 0.03], 0.014),
    );
  }
  for (const leg of LEGS) {
    const j = jointsOf(leg);
    const s = sideOf(leg);
    const n = legBoneNames(leg);
    const at = (v: Vec, dx: number, dy: number, dz: number): Vec => [
      v[0] + dx * s,
      v[1] + dy,
      v[2] + dz,
    ];
    if (isFront(leg)) {
      out.push(
        // Shoulder muscle, upper arm, forearm.
        // The shoulder's mass goes half with the chest: the blade turns
        // less than the arm under it.
        ball(
          `${n.upper}+Chest`,
          [0.17 * s, 1.18, 0.46],
          [0.14, 0.29, 0.18],
          0.08,
        ),
        limb(n.upper, j.pivot, j.point, 0.1, 0.12, 0.08, 0.85),
        limb(n.upper, j.point, j.mid, 0.12, 0.115, 0.06, 0.9),
        limb(n.mid, at(j.mid, -0.005, 0.01, 0), j.low, 0.116, 0.069, 0.035),
        ball(n.mid, at(j.mid, -0.015, -0.1, -0.02), [0.09, 0.15, 0.104], 0.04),
        ball(n.cannon, at(j.low, 0, 0, 0.012), [0.077, 0.074, 0.08], 0.025),
        limb(n.cannon, j.low, j.fetlock, 0.059, 0.056, 0.025, 0.95),
        ball(
          n.pastern,
          at(j.fetlock, 0, 0, -0.008),
          [0.069, 0.067, 0.076],
          0.02,
        ),
        limb(n.pastern, j.fetlock, j.coronet, 0.06, 0.064, 0.02),
      );
    } else {
      out.push(
        // The great muscle of the haunch, thigh and gaskin.
        ball(
          `${n.upper}+Hips`,
          [0.16 * s, 1.19, -0.6],
          [0.165, 0.28, 0.24],
          0.09,
        ),
        limb(n.upper, j.pivot, j.point, 0.12, 0.15, 0.09),
        limb(n.upper, j.point, j.mid, 0.17, 0.115, 0.07, 0.82),
        limb(n.mid, j.mid, j.low, 0.132, 0.07, 0.045, 0.85),
        ball(n.mid, at(j.mid, -0.015, -0.09, -0.12), [0.075, 0.13, 0.11], 0.05),
        ball(n.cannon, at(j.low, 0, 0.02, -0.01), [0.07, 0.086, 0.088], 0.025),
        limb(
          n.mid,
          at(j.low, 0, 0.1, 0.02),
          at(j.low, 0, 0.045, -0.04),
          0.035,
          0.036,
          0.03,
        ),
        limb(n.cannon, j.low, j.fetlock, 0.066, 0.059, 0.025, 0.92),
        ball(
          n.pastern,
          at(j.fetlock, 0, 0, -0.008),
          [0.071, 0.069, 0.078],
          0.02,
        ),
        limb(n.pastern, j.fetlock, j.coronet, 0.061, 0.066, 0.02),
      );
    }
  }
  return out;
}

const PARTS = parts();

/** The distance to the horse's skin: less than nothing inside it. */
export function horseField(x: number, y: number, z: number): number {
  let d = 10;
  for (const part of PARTS) {
    const e = part.distance(x, y, z);
    const k = part.blend;
    const h = Math.max(k - Math.abs(d - e), 0) / k;
    d = Math.min(d, e) - h * h * k * 0.25;
  }
  return d;
}

/** The point on the horse's skin that far along it and that far round it, in
 * turns (0 is the +x flank, 0.25 the top of the back), and `lift` proud of
 * it. For laying tack. */
export function onSkin(z: number, turn: number, lift = 0): THREE.Vector3 {
  const a = turn * Math.PI * 2;
  const x = Math.cos(a);
  const y = Math.sin(a);
  const heart = 1.15;
  // From close in, so that a leg or the neck is not met first.
  let far = 0.62;
  while (far > 0 && horseField(x * far, heart + y * far, z) > 0) far -= 0.003;
  const point = new THREE.Vector3(x * far, heart + y * far, z);
  const n = normalAt(horseField, point.x, point.y, point.z);
  return point.addScaledVector(new THREE.Vector3(...n), lift);
}

/** The way out from the skin at a point. */
export function skinNormal(at: THREE.Vector3): THREE.Vector3 {
  return new THREE.Vector3(...normalAt(horseField, at.x, at.y, at.z));
}

const boneIndex = (name: string): number => {
  const found = BONE_NAMES.indexOf(name);
  if (found < 0) throw new Error(`the horse has no bone called ${name}`);
  return found;
};

/** Up to four bones and how much each moves a point on or near the skin. */
export function weightsAt(
  x: number,
  y: number,
  z: number,
): [bones: number[], weights: number[]] {
  const found = new Map<string, number>();
  const distances = PARTS.map(p => p.distance(x, y, z));
  const nearest = Math.min(...distances);
  for (const [i, part] of PARTS.entries()) {
    const w = Math.exp(-(distances[i]! - nearest) / 0.032);
    if (w < 0.02) continue;
    // A part named for two bones goes half with each.
    const shared = part.bone.split('+');
    for (const bone of shared) {
      found.set(bone, Math.max(found.get(bone) ?? 0, w / shared.length));
    }
  }
  const best = [...found].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = best.reduce((s, [, w]) => s + w, 0);
  const bones = [0, 0, 0, 0];
  const weights = [0, 0, 0, 0];
  for (const [i, [name, w]] of best.entries()) {
    bones[i] = boneIndex(name);
    weights[i] = w / sum;
  }
  return [bones, weights];
}

/* ------------------------------------------------------------------ paint */

type Rgb = readonly [number, number, number];

const rgb = (hex: number): Rgb => [
  ((hex >> 16) & 255) / 255,
  ((hex >> 8) & 255) / 255,
  (hex & 255) / 255,
];

interface Palette {
  body: Rgb;
  /** Along the back, and where the light would catch. */
  top: Rgb;
  /** Shadowed hollows and the shoulder's and haunch's low edges. */
  shade: Rgb;
  belly: Rgb;
  /** Lower legs, ear tips. */
  points: Rgb;
  /** Round the nose, and the soft dark skin of the lips and nostrils. */
  muzzle: Rgb;
  nose: Rgb;
  hair: Rgb;
  hairLight: Rgb;
  hoof: Rgb;
  /** The line down a dun's back. */
  stripe?: Rgb;
  /** A star on the forehead. */
  star?: Rgb;
  /** The star runs down the nose. */
  blaze?: boolean;
  /** Legs with a white sock, by name. */
  socks?: readonly string[];
}

const PALETTES: Record<Coat, Palette> = {
  bay: {
    body: rgb(0x86563a),
    top: rgb(0xa8764e),
    shade: rgb(0x553323),
    belly: rgb(0xac855f),
    points: rgb(0x35241d),
    muzzle: rgb(0xa27a5a),
    nose: rgb(0x4a3830),
    hair: rgb(0x241813),
    hairLight: rgb(0x6a4632),
    hoof: rgb(0x55453a),
    star: rgb(0xe6dac4),
    blaze: true,
  },
  black: {
    body: rgb(0x565050),
    top: rgb(0x7c716c),
    shade: rgb(0x322c2d),
    belly: rgb(0x736158),
    points: rgb(0x2b2627),
    muzzle: rgb(0x7d6a60),
    nose: rgb(0x3a3334),
    hair: rgb(0x1d191b),
    hairLight: rgb(0x706461),
    hoof: rgb(0x4a423e),
    star: rgb(0xded6c8),
    socks: ['BackL'],
  },
  dun: {
    body: rgb(0xae9470),
    top: rgb(0xc4ac86),
    shade: rgb(0x7a634a),
    belly: rgb(0xcfbd9c),
    points: rgb(0x483425),
    muzzle: rgb(0xc9b48f),
    nose: rgb(0x5c4a3e),
    hair: rgb(0x362519),
    hairLight: rgb(0xa5865c),
    hoof: rgb(0x55432f),
    stripe: rgb(0x4a321f),
  },
};

const mix = (a: Rgb, b: Rgb, t: number): Rgb => {
  const k = Math.min(1, Math.max(0, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
};
const scale = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];

const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

function hash(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise from -1 to 1. */
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const u = smooth(0, 1, x - i);
  const v = smooth(0, 1, y - j);
  const w = smooth(0, 1, z - k);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c = (a: number, b: number, d: number): number =>
    hash(i + a, j + b, k + d);
  return (
    l(
      l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
      l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
      w,
    ) *
      2 -
    1
  );
}

/** Where the eyes sit on the skin, found from the side. */
function eyeAt(side: 1 | -1): THREE.Vector3 {
  const [, y, z] = onFace(0, 0.2, 0.002);
  let x = 0.3;
  while (x > 0 && horseField(x * side, y, z) > 0) x -= 0.002;
  return new THREE.Vector3(x * side, y, z);
}

function coatAt(coat: Coat, p: THREE.Vector3, n: THREE.Vector3): Rgb {
  const look = PALETTES[coat];
  const {x, y, z} = p;
  let colour = look.body;
  // Broad patches, and finer strokes lying along the body.
  const patch = noise(x * 5, y * 5, z * 3.5);
  const stroke = noise(x * 22 + patch * 2, y * 30, z * 9);
  // Light on top, deep underneath.
  colour = mix(colour, look.top, smooth(0.35, 0.95, n.y) * smooth(1, 1.4, y));
  colour = mix(colour, look.shade, smooth(-0.05, -0.8, n.y) * 0.8);
  colour = mix(colour, look.shade, smooth(0.1, 0.75, patch) * 0.45);
  colour = mix(colour, look.top, smooth(0.1, 0.75, -patch) * 0.4);
  // The pale belly and the insides of the legs.
  const belly =
    smooth(0.25, 0.85, -n.y) *
    smooth(1.12, 0.88, y) *
    smooth(0.75, 0.45, z) *
    smooth(-0.75, -0.5, z);
  colour = mix(colour, look.belly, belly);
  // Hollows, from how near the field is a little way out.
  const out = 0.09;
  const open = horseField(x + n.x * out, y + n.y * out, z + n.z * out) / out;
  colour = mix(colour, look.shade, smooth(0.95, 0.45, open));
  // Legs darkening into their points.
  const low = smooth(0.84, 0.52, y + noise(x * 16, y * 7, z * 16) * 0.07);
  colour = mix(colour, look.points, low);
  if (look.socks) {
    for (const leg of look.socks) {
      const j = jointsOf(leg as (typeof LEGS)[number]);
      if (
        Math.sign(x) === sideOf(leg as (typeof LEGS)[number]) &&
        Math.abs(z - j.fetlock[2]) < 0.14 &&
        y < 0.34 + noise(x * 30, 0, z * 30) * 0.03
      ) {
        colour = rgb(0xcfc6b6);
      }
    }
  }
  if (look.stripe) {
    const line = smooth(0.05, 0.015, Math.abs(x)) * smooth(0.55, 0.9, n.y);
    colour = mix(colour, look.stripe, line * smooth(0.5, 0.2, z));
    // Faint bars above the knees.
    if (y < 0.8 && y > 0.52 && Math.sin(y * 85) > 0.4) {
      colour = mix(colour, look.points, 0.35);
    }
  }
  const [down, off] = faceOf(y, z);
  if (z > 0.98 && down > -0.02) {
    // Paler round the nose, then dark and soft at the lips and nostrils.
    const nose = down + noise(x * 24, y * 24, z * 24) * 0.018;
    colour = mix(colour, look.muzzle, smooth(0.36, 0.45, nose) * 0.45);
    colour = mix(colour, look.nose, smooth(0.45, 0.55, nose) * 0.9);
    // The line of the mouth.
    if (down > 0.44 && n.x * x > 0) {
      const mouth = Math.abs(off + 0.071);
      colour = mix(colour, scale(look.nose, 0.45), smooth(0.014, 0.004, mouth));
    }
    // Shade under the cheek's round edge and down the hollow before it, and
    // light along the bone over them.
    const cheek = Math.hypot(down - 0.195, off + 0.1);
    if (Math.abs(x) > 0.035) {
      const edge = smooth(0.03, 0.006, Math.abs(cheek - 0.122));
      colour = mix(colour, look.shade, edge * smooth(0.06, -0.02, off) * 0.6);
      const ridge = Math.abs(off + 0.016 + (down - 0.2) * 0.02);
      const along = smooth(0.22, 0.28, down) * smooth(0.42, 0.34, down);
      colour = mix(colour, look.top, smooth(0.022, 0.006, ridge) * along * 0.8);
    }
    // Darker round the eye, with a pale brow over it.
    for (const side of [1, -1] as const) {
      const eye = EYES[side === 1 ? 0 : 1]!;
      const near = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
      colour = mix(colour, look.points, smooth(0.068, 0.04, near) * 0.85);
    }
  }
  if (look.star && n.y * 0.6258 + n.z * 0.78 > 0.3 && down > 0 && z > 1) {
    const ragged = noise(x * 60, y * 60, z * 60) * 0.008;
    // A star between the eyes, running down the nose in a thin stripe.
    const star = Math.hypot(x * 1.3, (down - 0.17) * 0.75) + ragged;
    colour = mix(colour, look.star, smooth(0.05, 0.036, star));
    if (look.blaze) {
      const half = 0.026 - 0.02 * smooth(0.2, 0.47, down) + ragged;
      const along = smooth(0.15, 0.19, down) * smooth(0.49, 0.44, down);
      const line = smooth(half + 0.006, half - 0.004, Math.abs(x));
      colour = mix(colour, look.star, line * along);
    }
  }
  // Brushwork.
  const brush = 1 + stroke * 0.13 + noise(x * 55, y * 55, z * 55) * 0.05;
  return scale(colour, brush);
}

/* ----------------------------------------------------------------- pieces */

/** A vertex of one of the added pieces: place, colour and bones. */
interface Point {
  at: Vec;
  colour: Rgb;
  bones: readonly (readonly [string, number])[];
}

const colourTo = new THREE.Color();

function toGeometry(
  positions: readonly number[],
  normals: readonly number[] | null,
  colours: readonly Rgb[],
  skins: readonly [number[], number[]][],
  indices: readonly number[],
): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  const colour: number[] = [];
  for (const [r, g, b] of colours) {
    colourTo.setRGB(
      Math.min(1, Math.max(0, r)),
      Math.min(1, Math.max(0, g)),
      Math.min(1, Math.max(0, b)),
      THREE.SRGBColorSpace,
    );
    colour.push(colourTo.r, colourTo.g, colourTo.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  geometry.setAttribute(
    'skinIndex',
    new THREE.Uint16BufferAttribute(
      skins.flatMap(s => s[0]),
      4,
    ),
  );
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(
      skins.flatMap(s => s[1]),
      4,
    ),
  );
  geometry.setIndex([...indices]);
  if (normals) {
    geometry.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(normals, 3),
    );
  } else geometry.computeVertexNormals();
  return geometry;
}

function skinOf(bones: Point['bones']): [number[], number[]] {
  const index = [0, 0, 0, 0];
  const weight = [0, 0, 0, 0];
  const sum = bones.reduce((s, [, w]) => s + w, 0);
  for (const [i, [name, w]] of bones.entries()) {
    index[i] = boneIndex(name);
    weight[i] = w / sum;
  }
  return [index, weight];
}

/**
 * A piece from rings of points, each ring joined to the next, its ends closed
 * to a point where the ring is one point. `flat` gives it facets, as locks of
 * hair and horn have. Seen from outside, a ring runs anticlockwise as the
 * rings climb.
 */
function loft(
  rings: readonly (readonly Point[])[],
  flat = true,
): THREE.BufferGeometry {
  const points: Point[] = [];
  const indices: number[] = [];
  const start = rings.map(ring => {
    const from = points.length;
    points.push(...ring);
    return from;
  });
  for (let r = 0; r + 1 < rings.length; r++) {
    const a = rings[r]!.length;
    const b = rings[r + 1]!.length;
    const n = Math.max(a, b);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const p = start[r]! + (i % a);
      const q = start[r]! + (j % a);
      const s = start[r + 1]! + (i % b);
      const t = start[r + 1]! + (j % b);
      if (a > 1) indices.push(p, q, b > 1 ? t : s);
      if (b > 1) indices.push(p, t, s);
    }
  }
  const geometry = toGeometry(
    points.flatMap(p => p.at),
    null,
    points.map(p => p.colour),
    points.map(p => skinOf(p.bones)),
    indices,
  );
  if (!flat) return geometry;
  const loose = geometry.toNonIndexed();
  loose.computeVertexNormals();
  loose.setIndex([...Array(loose.getAttribute('position').count).keys()]);
  geometry.dispose();
  return loose;
}

function hoof(coat: Coat, leg: (typeof LEGS)[number]): THREE.BufferGeometry {
  const look = PALETTES[coat];
  const j = jointsOf(leg);
  const bone = legBoneNames(leg).hoof;
  const sock = look.socks?.includes(leg);
  const horn = sock ? rgb(0x9c8a6e) : look.hoof;
  const [x, , z] = j.coronet;
  const wide = isFront(leg) ? 1 : 0.94;
  const ring = (y: number, r: number, forward: number, c: Rgb): Point[] =>
    Array.from({length: 9}, (_, i) => {
      const a = -(i / 9) * Math.PI * 2 + Math.PI / 2;
      return {
        at: [
          x + Math.cos(a) * r * wide,
          y,
          z + forward + Math.sin(a) * r * (Math.sin(a) > 0 ? 1.12 : 0.92),
        ],
        colour: scale(c, 1 + (i % 2 ? 0.12 : -0.06)),
        bones: [[bone, 1]],
      };
    });
  const centre = (y: number, c: Rgb): Point[] => [
    {at: [x, y, z + 0.014], colour: c, bones: [[bone, 1]]},
  ];
  return loft([
    centre(0.001, scale(horn, 0.5)),
    ring(0, 0.09, 0.018, scale(horn, 0.75)),
    ring(0.03, 0.086, 0.012, horn),
    ring(0.092, 0.069, -0.002, scale(horn, 0.9)),
    centre(0.105, horn),
  ]);
}

/** The shaggy hair over the heel and the top of the hoof. */
function feather(coat: Coat, leg: (typeof LEGS)[number]): THREE.BufferGeometry {
  const look = PALETTES[coat];
  const j = jointsOf(leg);
  const names = legBoneNames(leg);
  const base = look.socks?.includes(leg) ? rgb(0xd8d0c0) : look.points;
  const light = look.socks?.includes(leg) ? rgb(0xf0eadc) : look.hairLight;
  const [x, , z] = j.coronet;
  const sides = 10;
  const ring = (
    y: (i: number) => number,
    r: (i: number, back: number) => number,
    forward: number,
    colour: (i: number) => Rgb,
    bones: (back: number) => Point['bones'],
  ): Point[] =>
    Array.from({length: sides}, (_, i) => {
      const a = -(i / sides) * Math.PI * 2 + Math.PI / 2;
      const back = Math.max(0, -Math.sin(a));
      return {
        at: [
          x + Math.cos(a) * r(i, back),
          y(i),
          z + forward + Math.sin(a) * r(i, back) * 1.05,
        ],
        colour: colour(i),
        bones: bones(back),
      };
    });
  return loft([
    ring(
      i => 0.052 + (i % 2) * 0.034,
      (i, back) => 0.097 + back * 0.018 - (i % 2) * 0.008,
      -0.008,
      i => (i % 2 ? base : mix(base, light, 0.65)),
      () => [
        [names.pastern, 0.35],
        [names.hoof, 0.65],
      ],
    ),
    ring(
      () => 0.13,
      (_, back) => 0.079 + back * 0.022,
      -0.03,
      i => mix(base, light, (i % 3) * 0.14),
      () => [[names.pastern, 1]],
    ),
    ring(
      i => 0.215 + (i % 2) * 0.02,
      () => 0.055,
      -0.048,
      () => base,
      back => [
        [names.pastern, 0.5 + back * 0.3],
        [names.cannon, 0.5 - back * 0.3],
      ],
    ),
  ]);
}

/** The top of the skin straight under a point on the horse's middle line. */
function topOf(z: number, from = 2.4): number {
  let y = from;
  while (y > 0.5 && horseField(0, y, z) > 0) y -= 0.004;
  return y;
}

/** The thick mane standing along the crest, cut ragged, with a few locks
 * fallen to the near side. */
function mane(coat: Coat): THREE.BufferGeometry[] {
  const look = PALETTES[coat];
  const stations = 15;
  // Up and back, off the line of the neck.
  const up: Vec = [0, 0.77, -0.64];
  const rings: Point[][] = [];
  const roots: {at: Vec; bones: Point['bones']}[] = [];
  for (let i = 0; i < stations; i++) {
    const t = i / (stations - 1);
    const z = 0.34 + t * 0.66;
    const y = topOf(z);
    const rise = Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.8));
    const ragged = (i % 3 === 1 ? 0.9 : 1) + (hash(i, 3, 5) - 0.5) * 0.13;
    const tall = (0.045 + 0.115 * rise) * ragged * (i === 0 ? 0.3 : 1);
    const wide = 0.045 + 0.022 * rise;
    const neck = t < 0.45 ? 'Neck1' : 'Neck2';
    const sway = t < 0.5 ? 'Mane1' : 'Mane2';
    const root: Point['bones'] = [[neck, 1]];
    const mid: Point['bones'] = [
      [neck, 0.5],
      [sway, 0.5],
    ];
    const tip: Point['bones'] = [[sway, 1]];
    const shade = scale(look.hair, i % 2 ? 1.2 : 0.95);
    const high = mix(look.hair, look.hairLight, i % 2 ? 1 : 0.45);
    const at = (x: number, lift: number): Vec => [
      x,
      y + up[1] * lift,
      z + up[2] * lift,
    ];
    rings.push([
      {at: at(wide, -0.035), colour: shade, bones: root},
      {at: at(wide * 0.95, tall * 0.55), colour: shade, bones: mid},
      {
        at: at((hash(i, 11, 2) - 0.35) * 0.06, tall),
        colour: high,
        bones: tip,
      },
      {at: at(-wide * 1.1, tall * 0.5), colour: shade, bones: mid},
      {at: at(-wide, -0.035), colour: shade, bones: root},
    ]);
    roots.push({at: at(wide, tall * 0.25), bones: mid});
  }
  const end = (ring: readonly Point[]): Point[] => [ring[0]!];
  const out = [loft([end(rings[0]!), ...rings, end(rings[stations - 1]!)])];
  // Locks fallen over the near side of the crest.
  for (const i of [1, 3, 4, 6, 7, 9, 10, 12, 13]) {
    const root = roots[i]!;
    const [x, y, z] = root.at;
    const long = 0.13 + hash(i, 1, 9) * 0.13;
    let edge = x;
    const drop: Vec = [0, y - long * 0.78, z - long * 0.5];
    while (edge < 0.4 && horseField(edge, drop[1], drop[2]) < 0.012) {
      edge += 0.004;
    }
    const neck: Point['bones'] = root.bones;
    out.push(
      loft([
        [
          {
            at: [x - 0.012, y + 0.05, z + 0.058],
            colour: look.hair,
            bones: neck,
          },
          {at: [x + 0.028, y + 0.028, z], colour: look.hairLight, bones: neck},
          {
            at: [x - 0.012, y + 0.028, z - 0.062],
            colour: look.hair,
            bones: neck,
          },
          {at: [x - 0.04, y, z], colour: look.hair, bones: neck},
        ],
        [{at: [edge, drop[1], drop[2]], colour: look.hair, bones: neck}],
      ]),
    );
  }
  return out;
}

/** A tapered lock from a root ring to a tip. */
function lock(
  from: Vec,
  mid: Vec,
  tip: Vec,
  wide: number,
  thick: number,
  colours: readonly [Rgb, Rgb],
  bones: readonly [Point['bones'], Point['bones'], Point['bones']],
): THREE.BufferGeometry {
  const ring = (
    c: Vec,
    w: number,
    t: number,
    colour: Rgb,
    skin: Point['bones'],
  ): Point[] =>
    (
      [
        [w, 0],
        [0, t],
        [-w, 0],
        [0, -t],
      ] as const
    ).map(([dx, d]) => ({
      at: [c[0] + dx, c[1] + d * 0.55, c[2] + d * 0.83],
      colour,
      bones: skin,
    }));
  return loft([
    [
      {
        at: [from[0], from[1] + 0.012, from[2] - 0.015],
        colour: colours[0],
        bones: bones[0],
      },
    ],
    ring(from, wide * 0.75, thick * 0.7, colours[0], bones[0]),
    ring(mid, wide, thick, colours[1], bones[1]),
    [{at: tip, colour: colours[0], bones: bones[2]}],
  ]);
}

function forelock(coat: Coat): THREE.BufferGeometry[] {
  const look = PALETTES[coat];
  const root: Point['bones'] = [['Head', 1]];
  const end: Point['bones'] = [['Forelock', 1]];
  const mid: Point['bones'] = [
    ['Head', 0.5],
    ['Forelock', 0.5],
  ];
  return (
    [
      [0, 0.235, 0.05],
      [0.052, 0.19, 0.036],
      [-0.048, 0.2, 0.038],
    ] as const
  ).map(([x, long, wide], i) =>
    lock(
      onFace(x * 0.5, -0.03, 0.06),
      onFace(x * 0.85, 0.07, 0.1 - i * 0.004),
      onFace(x * 1.15, long, 0.082),
      wide,
      0.024,
      [look.hair, mix(look.hair, look.hairLight, 0.7)],
      [root, mid, end],
    ),
  );
}

/** The full tail: a thick fall of hair with loose locks round it. */
function tail(coat: Coat): THREE.BufferGeometry[] {
  const look = PALETTES[coat];
  // Where it runs, how wide and deep it is, and the bones there.
  const path: readonly [number, number, number, number, Point['bones']][] = [
    [1.43, -0.81, 0.07, 0.06, [['Hips', 1]]],
    [1.42, -0.92, 0.11, 0.095, [['Tail1', 1]]],
    [
      1.27,
      -0.995,
      0.15,
      0.12,
      [
        ['Tail1', 0.4],
        ['Tail2', 0.6],
      ],
    ],
    [1.06, -1.025, 0.175, 0.13, [['Tail2', 1]]],
    [
      0.84,
      -1.02,
      0.17,
      0.12,
      [
        ['Tail2', 0.35],
        ['Tail3', 0.65],
      ],
    ],
    [0.63, -1.01, 0.125, 0.09, [['Tail3', 1]]],
  ];
  const sides = 9;
  const rings = path.map(([y, z, wide, deep, bones], r) => {
    const before = path[Math.max(0, r - 1)]!;
    const after = path[Math.min(path.length - 1, r + 1)]!;
    const ty = after[0] - before[0];
    const tz = after[1] - before[1];
    const length = Math.hypot(ty, tz);
    return Array.from({length: sides}, (_, i): Point => {
      const a = (i / sides) * Math.PI * 2;
      const locks = i % 2 ? 0.72 : 1.08;
      const d = Math.sin(a) * deep * locks;
      return {
        at: [
          Math.cos(a) * wide * locks,
          y + (tz / length) * d + (i % 2 ? 0 : (hash(i, r, 7) - 0.5) * 0.07),
          z - (ty / length) * d,
        ],
        colour: mix(
          look.hair,
          look.hairLight,
          i % 2 ? 0 : 0.35 + hash(i, r, 3) * 0.55,
        ),
        bones,
      };
    });
  });
  const tip: Point[] = [
    {at: [0.015, 0.39, -0.97], colour: look.hair, bones: [['Tail3', 1]]},
  ];
  const root: Point[] = [
    {at: [0, 1.38, -0.72], colour: look.hair, bones: [['Hips', 1]]},
  ];
  const out = [loft([root, ...rings, tip])];
  for (const [x, y] of [
    [0.12, 0.53],
    [-0.13, 0.6],
    [0.02, 0.45],
  ] as const) {
    out.push(
      lock(
        [x * 0.8, 1.14, -1.08],
        [x * 1.3, 0.84, -1.12],
        [x * 0.9, y - 0.08, -1.04],
        0.06,
        0.035,
        [look.hair, look.hairLight],
        [[['Tail2', 1]], [['Tail3', 1]], [['Tail3', 1]]],
      ),
    );
  }
  return out;
}

function ear(coat: Coat, side: 1 | -1): THREE.BufferGeometry {
  const look = PALETTES[coat];
  const bone = side === 1 ? 'EarL' : 'EarR';
  const [x, y, z] = JOINT[bone];
  const bones: Point['bones'] = [[bone, 1]];
  const ring = (
    h: number,
    w: number,
    d: number,
    lean: number,
    colour: Rgb,
  ): Point[] =>
    (
      [
        [w, 0, colour],
        [w * 0.65, d, colour],
        // The hollow, facing forward.
        [0, d * 0.1, mix(look.muzzle, look.points, 0.45)],
        [-w * 0.65, d, colour],
        [-w, 0, colour],
        [0, -d, colour],
      ] as const
    ).map(([dx, dz, c]) => ({
      // Anticlockwise from above.
      at: [x + lean * side - dx, y + h, z + dz],
      colour: c,
      bones,
    }));
  return loft(
    [
      ring(-0.035, 0.042, 0.032, -0.004, look.body),
      ring(0.06, 0.046, 0.03, 0.014, look.body),
      ring(0.13, 0.03, 0.018, 0.02, mix(look.body, look.points, 0.6)),
      [
        {
          at: [x + 0.016 * side, y + 0.2, z + 0.006],
          colour: look.points,
          bones,
        },
      ],
    ],
    false,
  );
}

const EYES = [eyeAt(1), eyeAt(-1)] as const;

/** A dark, wet eye with a spot of the sky in it, and a lid over it. */
function eye(coat: Coat, side: 1 | -1): THREE.BufferGeometry[] {
  const look = PALETTES[coat];
  const at = EYES[side === 1 ? 0 : 1]!;
  const head: Point['bones'] = [['Head', 1]];
  const oval = (
    out: number,
    tall: number,
    long: number,
    colour: Rgb,
    dy = 0,
    dz = 0,
  ): Point[] =>
    Array.from({length: 7}, (_, i) => {
      const a = (i / 7) * Math.PI * 2 * side;
      return {
        at: [
          at.x + out * side,
          at.y + dy + Math.sin(a) * tall,
          at.z + dz + Math.cos(a) * long,
        ],
        colour,
        bones: head,
      };
    });
  const point = (out: number, colour: Rgb, dy = 0, dz = 0): Point[] => [
    {at: [at.x + out * side, at.y + dy, at.z + dz], colour, bones: head},
  ];
  const black = rgb(0x0b0807);
  return [
    loft([
      oval(-0.012, 0.036, 0.045, scale(look.points, 0.8)),
      oval(0.005, 0.028, 0.036, black),
      point(0.012, black),
    ]),
    loft([
      oval(0.0095, 0.009, 0.01, rgb(0xf4efe2), 0.01, 0.012),
      point(0.014, rgb(0xffffff), 0.01, 0.012),
    ]),
    // The lid, a ridge over the eye.
    lock(
      [at.x - 0.006 * side, at.y + 0.024, at.z - 0.046],
      [at.x + 0.004 * side, at.y + 0.036, at.z + 0.002],
      [at.x - 0.006 * side, at.y + 0.016, at.z + 0.052],
      0.014,
      0.012,
      [look.points, mix(look.body, look.points, 0.35)],
      [head, head, head],
    ),
  ];
}

function nostril(coat: Coat, side: 1 | -1): THREE.BufferGeometry {
  const look = PALETTES[coat];
  // Out along the muzzle's own slant until clear of the skin.
  const from = new THREE.Vector3(...onFace(0.04 * side, 0.56, 0.004));
  const dir = new THREE.Vector3(...onFace(0.8 * side, 0.36, 0.5))
    .sub(new THREE.Vector3(...onFace(0, 0, 0)))
    .normalize();
  const at = from.clone();
  while (horseField(at.x, at.y, at.z) < 0) at.addScaledVector(dir, 0.002);
  const across = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
  const up = dir.clone().cross(across).normalize();
  const bones: Point['bones'] = [['Head', 1]];
  const oval = (out: number, w: number, h: number, colour: Rgb): Point[] =>
    Array.from({length: 6}, (_, i) => {
      const a = (i / 6) * Math.PI * 2;
      const p = at
        .clone()
        .addScaledVector(dir, out)
        .addScaledVector(across, Math.cos(a) * w)
        .addScaledVector(up, Math.sin(a) * h);
      return {at: [p.x, p.y, p.z], colour, bones};
    });
  const deep = at.clone().addScaledVector(dir, 0.001);
  return loft([
    oval(-0.012, 0.021, 0.027, scale(look.nose, 1.15)),
    oval(0.0015, 0.013, 0.019, rgb(0x120b09)),
    [{at: [deep.x, deep.y, deep.z], colour: rgb(0x120b09), bones}],
  ]);
}

/* ------------------------------------------------------------------ whole */

/** Triangles of the body's skin. */
const BODY_TRIANGLES = 3300;

let bodyShape:
  | {positions: number[]; indices: number[]; normals: number[]}
  | undefined;

function body(): NonNullable<typeof bodyShape> {
  if (bodyShape) return bodyShape;
  const skin = skinOver(horseField, {
    min: [-0.42, 0.05, -0.95],
    max: [0.42, 2.14, 1.52],
    cell: 0.019,
    triangles: BODY_TRIANGLES,
    // More where the eye looks: the head, and the joints of the legs.
    weight: (_, y, z) => (z > 0.95 && y > 1.4 ? 5 : y < 0.75 ? 3 : 1),
  });
  const normals: number[] = [];
  for (let i = 0; i < skin.positions.length; i += 3) {
    normals.push(
      ...normalAt(
        horseField,
        skin.positions[i]!,
        skin.positions[i + 1]!,
        skin.positions[i + 2]!,
      ),
    );
  }
  bodyShape = {...skin, normals};
  return bodyShape;
}

function paintedBody(coat: Coat): THREE.BufferGeometry {
  const {positions, indices, normals} = body();
  const colours: Rgb[] = [];
  const skins: [number[], number[]][] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < positions.length; i += 3) {
    p.set(positions[i]!, positions[i + 1]!, positions[i + 2]!);
    n.set(normals[i]!, normals[i + 1]!, normals[i + 2]!);
    colours.push(coatAt(coat, p, n));
    skins.push(weightsAt(p.x, p.y, p.z));
  }
  return toGeometry(positions, normals, colours, skins, indices);
}

const painted = new Map<Coat, THREE.BufferGeometry>();

/** The horse of one coat as one geometry, in the bind space of
 * horseRig.ts. Shared: do not move it. */
export function horseGeometry(coat: Coat): THREE.BufferGeometry {
  let made = painted.get(coat);
  if (made) return made;
  const added = [
    ...LEGS.flatMap(leg => [hoof(coat, leg), feather(coat, leg)]),
    ...mane(coat),
    ...forelock(coat),
    ...tail(coat),
    ...([1, -1] as const).flatMap(s => [
      ear(coat, s),
      ...eye(coat, s),
      nostril(coat, s),
    ]),
  ].map(g => {
    // Indexed, as the body is, so that they merge.
    if (!g.index) {
      g.setIndex([...Array(g.getAttribute('position').count).keys()]);
    }
    return g;
  });
  const pieces = [paintedBody(coat), ...added];
  const merged = mergeGeometries(pieces);
  if (!merged) throw new Error('the horse does not go together');
  made = merged;
  made.computeBoundingBox();
  made.computeBoundingSphere();
  painted.set(coat, made);
  return made;
}
