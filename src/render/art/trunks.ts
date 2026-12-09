/**
 * The stems of the painted trees (paintedTrees.ts), as numbers: the one list
 * the trees are built from and a woodcutter is stood by (gatherSpot.ts), so
 * that the axe lands on the bark where the bark is drawn.
 *
 * The stems are listed as the trees are built, before each is stood on the
 * ground and made 1 high (`STOOD`); `stemsAt` answers for a tree as drawn.
 */
import * as THREE from 'three';

export type Vec3 = [number, number, number];

/** Sides a stem is built with, near enough to be worked at. */
export const STEM_SIDES = 5;

export interface Stem {
  /** Where it runs, foot first. */
  path: Vec3[];
  /** Its radius at each point of the path. */
  girth: number[];
  /** How much its roots spread at the foot, as a share of its girth there. */
  flare: number;
  /** How far its bark is knotted in and out, as a share of its girth. */
  knots: number;
}

/**
 * The rings of a length of trunk or branch along `path`: for each point of
 * it, `sides` places round it, each the way out from the middle and how far.
 * Roots spread at the first.
 */
export function ringsOf(
  path: readonly Vec3[],
  radii: readonly number[],
  sides: number,
  knots: number,
  flare: number,
): {at: THREE.Vector3; out: THREE.Vector3}[][] {
  const points = path.map(p => new THREE.Vector3(...p));
  let side = new THREE.Vector3(1, 0, 0);
  return points.map((p, i) => {
    const along = points[Math.min(i + 1, points.length - 1)]!.clone()
      .sub(points[Math.max(i - 1, 0)]!)
      .normalize();
    side = side.clone().addScaledVector(along, -side.dot(along)).normalize();
    const other = along.clone().cross(side);
    return Array.from({length: sides}, (_, j) => {
      const a = (j / sides) * Math.PI * 2;
      const out = side
        .clone()
        .multiplyScalar(Math.cos(a))
        .addScaledVector(other, Math.sin(a));
      let r = radii[i]! * (1 + Math.sin(a * 3 + i * 2.1) * knots);
      if (i === 0 && flare > 0) r *= 1 + flare * (0.6 + 0.4 * Math.cos(a * 4));
      return {at: p.clone().addScaledVector(out, r), out};
    });
  });
}

/** A broad-leaved tree's trunk: slim, and leaning this much. */
function broad(lean: number): Stem {
  return {
    path: [
      [0, 0, 0],
      [lean * 0.75 + 0.02, 0.16, 0.015],
      [lean * 0.45 - 0.03, 0.34, -0.02],
      [lean, 0.52, 0.01],
      [lean * 0.8 + 0.02, 0.72, 0],
    ],
    girth: [0.05, 0.036, 0.03, 0.022, 0.009],
    flare: 0.55,
    knots: 0.12,
  };
}

/** Bamboo's canes: x, z and height of each, and how far it leans out. */
const CANES = [
  [-0.15, 0.05, 0.9],
  [0.02, -0.1, 1],
  [0.16, 0.07, 0.8],
  [0, 0.14, 0.66],
  [-0.07, -0.04, 0.74],
] as const;

export const caneLean = (i: number): number => 1.4 + (i % 2) * 0.25;

/** The stems of each painted species, in the order paintedTrees.ts makes
 * them: three broad-leaved, a black pine, a cedar and bamboo. */
export const STEMS: readonly (readonly Stem[])[] = [
  [broad(0.05)],
  [broad(-0.08)],
  [broad(0.09)],
  [
    {
      path: [
        [0, 0, 0],
        [0.11, 0.2, 0],
        [-0.05, 0.42, 0.03],
        [0.08, 0.63, -0.02],
        [0, 0.86, 0],
      ],
      girth: [0.07, 0.052, 0.044, 0.034, 0.018],
      flare: 0.7,
      knots: 0.22,
    },
  ],
  [
    {
      path: [
        [0, 0, 0],
        [0.01, 0.4, 0],
        [0, 0.82, 0],
      ],
      girth: [0.062, 0.042, 0.016],
      flare: 0.6,
      knots: 0.14,
    },
  ],
  CANES.map(([x, z, h], i) => ({
    path: [
      [x, 0, z],
      [x * 1.1, h * 0.55, z * 1.1],
      [x * caneLean(i), h, z * caneLean(i)],
    ],
    girth: [0.021, 0.018, 0.01],
    flare: 0,
    knots: 0.02,
  })),
];

/**
 * How each species is stood once built (finish in paintedTrees.ts): the
 * height of its lowest point, a root, and how tall it is with its crown,
 * both as built. Measured from the trees; trunks.test.ts holds the stems to
 * the bark as drawn, and fails when a tree is changed and these are not.
 */
const STOOD: readonly (readonly [floor: number, size: number])[] = [
  [-0.025995, 1.067257],
  [-0.012727, 1.133211],
  [-0.036899, 1.117367],
  [-0.057348, 1.138671],
  [-0.002479, 1.053665],
  [-0.000779, 1.091483],
];

const drawn = new WeakMap<Stem, THREE.Vector3[][]>();

/** A stem cut level: its middle, and how far out its bark is. */
export interface StemCut {
  x: number;
  z: number;
  /** Taken all round. */
  radius: number;
  /** The way `from`: radians from +z toward +x. */
  edge(from: number): number;
}

/**
 * The stems of the `n`th species cut at height `y`, in the tree's own space
 * as it is drawn: its lowest point on the ground, y up, and 1 its height.
 */
export function stemsAt(n: number, y: number): StemCut[] {
  const [floor, size] = STOOD[n]!;
  return STEMS[n]!.map(stem => {
    const cut = stemAt(stem, y * size + floor);
    return {
      x: cut.x / size,
      z: cut.z / size,
      radius: cut.radius / size,
      edge: from => cut.edge(from) / size,
    };
  });
}

/** A stem cut at height `y`, as it is built. Past its top or under its
 * foot, as at the nearest end. */
function stemAt(stem: Stem, y: number): StemCut {
  let rings = drawn.get(stem);
  if (!rings) {
    rings = ringsOf(
      stem.path,
      stem.girth,
      STEM_SIDES,
      stem.knots,
      stem.flare,
    ).map(ring => ring.map(({at}) => at));
    drawn.set(stem, rings);
  }
  // Where the level cuts the edges of the bark's triangles (limb in
  // paintedTrees.ts): round each ring, up from it and across each side.
  const cut: THREE.Vector3[] = [];
  const cross = (a: THREE.Vector3, b: THREE.Vector3): void => {
    if (a.y < y === b.y < y) return;
    cut.push(a.clone().lerp(b, (y - a.y) / (b.y - a.y)));
  };
  for (const [i, ring] of rings.entries()) {
    const next = rings[i + 1];
    for (const [j, a] of ring.entries()) {
      const k = (j + 1) % ring.length;
      cross(a, ring[k]!);
      if (!next) continue;
      cross(a, next[j]!);
      cross(a, next[k]!);
    }
  }
  if (cut.length === 0) {
    const [low, high] = [rings[0]!, rings.at(-1)!];
    cut.push(...(y < low[0]!.y ? low : high));
  }
  const mid = cut
    .reduce((sum, p) => sum.add(p), new THREE.Vector3())
    .divideScalar(cut.length);
  const round = cut
    .map(p => ({x: p.x - mid.x, z: p.z - mid.z}))
    .sort((a, b) => Math.atan2(a.x, a.z) - Math.atan2(b.x, b.z));
  const radius =
    round.reduce((sum, p) => sum + Math.hypot(p.x, p.z), 0) / round.length;
  return {
    x: mid.x,
    z: mid.z,
    radius,
    edge(from) {
      // Where the ray from the middle crosses the outline.
      const [dx, dz] = [Math.sin(from), Math.cos(from)];
      for (const [i, p] of round.entries()) {
        const q = round[(i + 1) % round.length]!;
        const [ex, ez] = [q.x - p.x, q.z - p.z];
        const det = ex * dz - ez * dx;
        if (Math.abs(det) < 1e-12) continue;
        const along = (p.z * dx - p.x * dz) / det;
        const out = (p.z * ex - p.x * ez) / det;
        if (along >= 0 && along <= 1 && out > 0) return out;
      }
      return radius;
    },
  };
}
