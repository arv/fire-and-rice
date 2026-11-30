/**
 * A stand-in horse. The pack has none, so this one is made by code until a
 * rigged model is chosen: rounded sections strung along each part, in the
 * pack's flat facets. A bay, short-legged and deep as Japan's horses were.
 * It faces +z, hooves on the ground.
 */
import * as THREE from 'three';

export interface Horse {
  /** Faces +z, hooves on the ground, the saddle over the origin. */
  object: THREE.Group;
  /** Where the reins meet the bit, on the +x side. */
  bit: THREE.Vector3;
}

/** The top of the saddle, in metres. */
export const SADDLE_HEIGHT = 1.37;

const BIT: readonly [number, number, number] = [0.075, 1.5, 1.29];

function lambert(color: number): THREE.Material {
  return new THREE.MeshLambertMaterial({color, flatShading: true});
}

const coat = lambert(0x86512e);
const points = lambert(0x35231a);
const hair = lambert(0x1c120c);
const muzzle = lambert(0x40302a);
const hoof = lambert(0x15100d);
const cloth = lambert(0x9a2c1e);
const lacquer = lambert(0x1d1512);
const gilt = lambert(0xb08a3e);
const leather = lambert(0x4a2c1a);
const eyeWhite = lambert(0xd9d0bd);

/**
 * One cross-section: its middle in the side view [z, y], half its width,
 * and how far it reaches to either side of the middle across the path
 * ("up" is to the left of the way the path runs, seen from the +x side).
 */
type Section = readonly [
  z: number,
  y: number,
  wide: number,
  up: number,
  down: number,
];

const SIDES = 10;

function shaded(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * A skin over a run of sections, offset `x` to the side. `arc` keeps only
 * part of the way round, in turns, with 0.25 along "up": for cloth that
 * lies over a back.
 */
function loft(
  sections: readonly Section[],
  material: THREE.Material,
  x = 0,
  arc: readonly [number, number] = [0, 1],
): THREE.Mesh {
  // The last section's normal, so that no ring turns over on the next.
  let lastZ = 0;
  let lastY = 1;
  const rings = sections.map(([z, y, wide, up, down], i) => {
    const before = sections[Math.max(0, i - 1)]!;
    const after = sections[Math.min(sections.length - 1, i + 1)]!;
    const dz = after[0] - before[0];
    const dy = after[1] - before[1];
    const length = Math.hypot(dz, dy) || 1;
    // The path's left-hand normal in the side view.
    let nz = -dy / length;
    let ny = dz / length;
    if (nz * lastZ + ny * lastY < 0) {
      nz = -nz;
      ny = -ny;
    }
    lastZ = nz;
    lastY = ny;
    return Array.from({length: SIDES + 1}, (_, j) => {
      const angle = (arc[0] + ((arc[1] - arc[0]) * j) / SIDES) * Math.PI * 2;
      const rise = Math.sin(angle) * (Math.sin(angle) > 0 ? up : down);
      return [x + Math.cos(angle) * wide, y + ny * rise, z + nz * rise];
    });
  });
  const positions: number[] = [];
  const index: number[] = [];
  const across = SIDES + 1;
  for (const ring of rings) for (const point of ring) positions.push(...point);
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < SIDES; j++) {
      const a = i * across + j;
      const b = a + across;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  // Close both ends.
  if (arc[1] - arc[0] === 1) {
    for (const i of [0, rings.length - 1]) {
      const middle = positions.length / 3;
      positions.push(x, sections[i]![1], sections[i]![0]);
      for (let j = 0; j < SIDES; j++) {
        index.push(middle, i * across + j, i * across + j + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = shaded(geometry, material);
  (mesh.material as THREE.Material).side = THREE.DoubleSide;
  return mesh;
}

/** A thin round line from one point to another: a rein or a strap. */
export function strap(
  from: THREE.Vector3,
  to: THREE.Vector3,
  thick = 0.018,
): THREE.Mesh {
  const along = to.clone().sub(from);
  const geometry = new THREE.CylinderGeometry(
    thick / 2,
    thick / 2,
    along.length(),
    5,
  ).translate(0, along.length() / 2, 0);
  const mesh = shaded(geometry, leather);
  mesh.position.copy(from);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    along.normalize(),
  );
  return mesh;
}

/** The Japanese stirrup: a deep tongue under the foot, turned up in front. */
export function stirrup(under: THREE.Vector3): THREE.Group {
  const group = new THREE.Group();
  const sole = shaded(new THREE.BoxGeometry(0.1, 0.025, 0.26), lacquer);
  const toe = shaded(new THREE.BoxGeometry(0.1, 0.12, 0.03), lacquer);
  toe.position.set(0, 0.05, 0.13);
  group.add(sole, toe);
  group.position.copy(under);
  return group;
}

/**
 * Cloth, girth and seat, with the high bow and cantle. `over(z, turn)` is
 * the point just proud of the horse's body that far along it and that far
 * round it, in turns, 0.25 being straight up.
 */
export function saddle(
  over: (z: number, turn: number) => THREE.Vector3,
): THREE.Group {
  const group = new THREE.Group();
  const sheet = (
    stations: readonly number[],
    from: number,
    to: number,
    material: THREE.Material,
    lift = 0,
  ): THREE.Mesh => {
    const steps = 12;
    const positions: number[] = [];
    const index: number[] = [];
    for (const z of stations) {
      for (let j = 0; j <= steps; j++) {
        const point = over(z, from + ((to - from) * j) / steps);
        positions.push(point.x, point.y + lift, point.z);
      }
    }
    for (let i = 0; i + 1 < stations.length; i++) {
      for (let j = 0; j < steps; j++) {
        const a = i * (steps + 1) + j;
        const b = a + steps + 1;
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const mesh = shaded(geometry, material);
    material.side = THREE.DoubleSide;
    return mesh;
  };
  group.add(
    sheet([-0.28, -0.19, -0.09, 0.01, 0.11, 0.2], -0.04, 0.54, cloth),
    sheet([0.06, 0.13], -0.25, 0.75, leather, 0.002),
    sheet([-0.22, -0.12, -0.02, 0.08, 0.17], 0.15, 0.35, lacquer, 0.035),
  );
  for (const [z, wide] of [
    [0.18, 0.12],
    [-0.23, 0.11],
  ] as const) {
    const top = over(z, 0.25).y;
    const bow = shaded(
      new THREE.TorusGeometry(wide, 0.028, 5, 10, Math.PI),
      lacquer,
    );
    bow.position.set(0, top - wide * 0.35, z);
    const trim = shaded(
      new THREE.TorusGeometry(wide + 0.022, 0.01, 4, 10, Math.PI),
      gilt,
    );
    trim.position.copy(bow.position);
    group.add(bow, trim);
  }
  return group;
}

const BARREL: readonly Section[] = [
  [-0.83, 1.1, 0.05, 0.08, 0.1],
  [-0.74, 1.11, 0.19, 0.2, 0.22],
  [-0.55, 1.1, 0.255, 0.24, 0.25],
  [-0.3, 1.07, 0.225, 0.2, 0.27],
  [-0.02, 1.06, 0.24, 0.19, 0.29],
  [0.25, 1.07, 0.235, 0.21, 0.28],
  [0.45, 1.1, 0.24, 0.25, 0.28],
  [0.62, 1.08, 0.2, 0.2, 0.24],
  [0.73, 1.05, 0.08, 0.11, 0.13],
];

const NECK: readonly Section[] = [
  [0.42, 1.1, 0.17, 0.2, 0.24],
  [0.62, 1.32, 0.13, 0.17, 0.2],
  [0.77, 1.54, 0.095, 0.14, 0.15],
  [0.9, 1.72, 0.082, 0.11, 0.11],
  [0.97, 1.79, 0.075, 0.085, 0.09],
];

const HEAD: readonly Section[] = [
  [0.9, 1.81, 0.07, 0.08, 0.08],
  [1.01, 1.765, 0.11, 0.11, 0.15],
  [1.14, 1.66, 0.085, 0.09, 0.115],
  [1.27, 1.55, 0.062, 0.068, 0.075],
];

const MUZZLE: readonly Section[] = [
  [1.265, 1.554, 0.063, 0.069, 0.076],
  [1.34, 1.49, 0.072, 0.072, 0.072],
  [1.38, 1.455, 0.045, 0.045, 0.045],
];

/** The crest of the mane, lying along the top of the neck. */
const MANE: readonly Section[] = [
  [0.27, 1.31, 0.012, 0.02, 0.02],
  [0.43, 1.47, 0.035, 0.07, 0.07],
  [0.59, 1.65, 0.035, 0.075, 0.08],
  [0.75, 1.81, 0.032, 0.065, 0.07],
  [0.89, 1.89, 0.025, 0.04, 0.05],
  [0.99, 1.87, 0.012, 0.02, 0.02],
];

const TAIL: readonly Section[] = [
  [-0.76, 1.24, 0.045, 0.05, 0.05],
  [-0.93, 1.19, 0.075, 0.08, 0.08],
  [-1.03, 0.97, 0.1, 0.11, 0.11],
  [-1.05, 0.7, 0.085, 0.095, 0.095],
  [-1.02, 0.46, 0.012, 0.015, 0.015],
];

/** Each leg: the muscled top in the coat, then the dark lower leg. */
const FORE: readonly [readonly Section[], readonly Section[]] = [
  [
    [0.5, 1.06, 0.09, 0.14, 0.14],
    [0.52, 0.8, 0.075, 0.09, 0.095],
    [0.53, 0.56, 0.055, 0.058, 0.06],
  ],
  [
    [0.53, 0.57, 0.056, 0.06, 0.062],
    [0.535, 0.49, 0.062, 0.062, 0.068],
    [0.53, 0.42, 0.04, 0.04, 0.044],
    [0.525, 0.18, 0.038, 0.038, 0.042],
    [0.535, 0.12, 0.052, 0.052, 0.055],
    [0.56, 0.075, 0.044, 0.044, 0.046],
  ],
];

const HIND: readonly [readonly Section[], readonly Section[]] = [
  [
    [-0.56, 1.12, 0.11, 0.2, 0.2],
    [-0.54, 0.88, 0.09, 0.13, 0.14],
    [-0.65, 0.66, 0.062, 0.076, 0.082],
    [-0.73, 0.54, 0.05, 0.058, 0.062],
  ],
  [
    [-0.73, 0.55, 0.051, 0.06, 0.064],
    [-0.73, 0.47, 0.046, 0.05, 0.056],
    [-0.67, 0.19, 0.038, 0.04, 0.043],
    [-0.65, 0.12, 0.052, 0.052, 0.056],
    [-0.62, 0.075, 0.044, 0.044, 0.046],
  ],
];

/** Where a leg's hoof stands. */
const HOOVES = [
  [0.15, 0.565],
  [-0.15, 0.565],
  [0.16, -0.615],
  [-0.16, -0.615],
] as const;

export function buildHorse(): Horse {
  const group = new THREE.Group();
  group.add(
    loft(BARREL, coat),
    loft(NECK, coat),
    loft(HEAD, coat),
    loft(MUZZLE, muzzle),
    loft(MANE, hair),
    loft(TAIL, hair),
  );
  for (const side of [1, -1]) {
    for (const [leg, x] of [
      [FORE, 0.15],
      [HIND, 0.16],
    ] as const) {
      group.add(loft(leg[0], coat, x * side), loft(leg[1], points, x * side));
    }
    const ear = shaded(new THREE.ConeGeometry(0.038, 0.17, 5), coat);
    ear.position.set(0.062 * side, 1.94, 0.94);
    ear.rotation.set(0.15, 0, -0.22 * side);
    const white = shaded(new THREE.SphereGeometry(0.022, 6, 4), eyeWhite);
    white.position.set(0.097 * side, 1.77, 1.06);
    const eye = shaded(new THREE.SphereGeometry(0.021, 6, 4), hair);
    eye.position.set(0.11 * side, 1.77, 1.067);
    const nostril = shaded(new THREE.SphereGeometry(0.018, 5, 4), hair);
    nostril.position.set(0.048 * side, 1.5, 1.375);
    group.add(ear, white, eye, nostril);
  }
  for (const [x, z] of HOOVES) {
    const foot = shaded(
      new THREE.CylinderGeometry(0.055, 0.074, 0.09, 8),
      hoof,
    );
    foot.position.set(x, 0.045, z);
    group.add(foot);
  }
  // The forelock, and the headstall round the face.
  group.add(
    loft(
      [
        [0.94, 1.9, 0.03, 0.03, 0.03],
        [1.05, 1.86, 0.035, 0.025, 0.025],
        [1.11, 1.78, 0.008, 0.008, 0.008],
      ],
      hair,
    ),
    loft(
      [
        [1.215, 1.597, 0.081, 0.088, 0.101],
        [1.245, 1.572, 0.077, 0.083, 0.095],
      ],
      cloth,
    ),
  );
  // The same saddle as the rigged horse wears, on this back's own shape.
  group.add(
    saddle((z, turn) => {
      const i = Math.max(
        1,
        BARREL.findIndex(section => section[0] >= z),
      );
      const [z0, y0, w0, u0, d0] = BARREL[i - 1]!;
      const [z1, y1, w1, u1, d1] = BARREL[i]!;
      const t = (z - z0) / (z1 - z0);
      const mix = (a: number, b: number): number => a + (b - a) * t;
      const angle = turn * Math.PI * 2;
      const rise = Math.sin(angle);
      return new THREE.Vector3(
        Math.cos(angle) * (mix(w0, w1) + 0.018),
        mix(y0, y1) + rise * ((rise > 0 ? mix(u0, u1) : mix(d0, d1)) + 0.018),
        z,
      );
    }),
  );
  return {object: group, bit: new THREE.Vector3(...BIT)};
}
