/**
 * A fish, built by code: the pack's two are a skewer and a split dried one
 * that reads as a pouch. This one is drawn for its outline, with a forked
 * tail, fins, an eye, a dark back and a pale belly, in the pack's flat
 * facets.
 *
 * It hangs by the tail: the pivot is the top of the tail, the head points
 * down, and its side faces +z.
 */
import * as THREE from 'three';

const BACK = new THREE.Color(0x3f5f73);
const SIDE = new THREE.Color(0xa9bcc4);
const BELLY = new THREE.Color(0xe4e2d4);
const FIN = new THREE.Color(0x56707c);
const EYE = new THREE.Color(0x14110e);
const EYE_RING = new THREE.Color(0xf2efe2);

type Point = readonly [number, number, number];

/**
 * The body from tail to nose, for a fish one unit long: how far down, half
 * the height of the side seen, and half the thickness.
 */
const SECTIONS: readonly (readonly [number, number, number])[] = [
  [0.17, 0.035, 0.018],
  [0.3, 0.085, 0.04],
  [0.47, 0.15, 0.062],
  [0.65, 0.165, 0.068],
  [0.8, 0.125, 0.056],
  [0.92, 0.07, 0.036],
  [1, 0.012, 0.01],
];

/** Points round one section; +x is the back, -x the belly. */
const AROUND = 8;

let shared: THREE.BufferGeometry | null = null;

function fishGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const triangle = (a: Point, b: Point, c: Point, color: THREE.Color): void => {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(color.r, color.g, color.b);
  };
  const ring = ([down, high, thick]: readonly [
    number,
    number,
    number,
  ]): Point[] =>
    Array.from({length: AROUND}, (_, i): Point => {
      const angle = (i / AROUND) * Math.PI * 2;
      return [Math.cos(angle) * high, -down, Math.sin(angle) * thick];
    });
  const rings = SECTIONS.map(ring);
  for (let s = 0; s + 1 < rings.length; s++) {
    for (let i = 0; i < AROUND; i++) {
      const j = (i + 1) % AROUND;
      const middle = Math.cos(((i + 0.5) / AROUND) * Math.PI * 2);
      const color = middle > 0.5 ? BACK : middle < -0.5 ? BELLY : SIDE;
      triangle(rings[s]![i]!, rings[s + 1]![i]!, rings[s]![j]!, color);
      triangle(rings[s]![j]!, rings[s + 1]![i]!, rings[s + 1]![j]!, color);
    }
  }
  // The forked tail, and a fin along the back and under the belly.
  for (const way of [1, -1]) {
    triangle([0, -0.2, 0], [way * 0.21, 0, 0], [way * 0.035, -0.09, 0], FIN);
  }
  triangle([0.13, -0.42, 0], [0.26, -0.46, 0], [0.15, -0.68, 0], FIN);
  triangle([-0.08, -0.32, 0], [-0.18, -0.34, 0], [-0.12, -0.46, 0], FIN);
  // On each side a round eye, and the edge of the gill cover behind it.
  const disc = (
    y: number,
    z: number,
    radius: number,
    color: THREE.Color,
  ): void => {
    const rim = (i: number): Point => [
      0.02 + Math.cos((i / 8) * Math.PI * 2) * radius,
      y + Math.sin((i / 8) * Math.PI * 2) * radius,
      z,
    ];
    for (let i = 0; i < 8; i++) {
      triangle([0.02, y, z], rim(i), rim(i + 1), color);
    }
  };
  for (const face of [1, -1]) {
    disc(-0.86, face * 0.064, 0.038, EYE_RING);
    disc(-0.862, face * 0.068, 0.021, EYE);
    // A crescent bowed toward the tail.
    const gill: readonly (readonly [number, number])[] = [
      [0.11, -0.79],
      [0.05, -0.735],
      [-0.03, -0.73],
      [-0.095, -0.775],
    ];
    for (let i = 0; i + 1 < gill.length; i++) {
      const [x0, y0] = gill[i]!;
      const [x1, y1] = gill[i + 1]!;
      const z = face * 0.072;
      triangle([x0, y0, z], [x1, y1, z], [x1, y1 - 0.022, z], BACK);
      triangle([x0, y0, z], [x1, y1 - 0.022, z], [x0, y0 - 0.022, z], BACK);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const material = new THREE.MeshLambertMaterial({
  vertexColors: true,
  flatShading: true,
  side: THREE.DoubleSide,
  // The side seen often faces away from the sun.
  emissive: 0x1c2428,
});

/** `length` in metres, nose to tail. */
export function buildFish(length: number): THREE.Mesh {
  shared ??= fishGeometry();
  const mesh = new THREE.Mesh(shared, material);
  mesh.scale.setScalar(length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
