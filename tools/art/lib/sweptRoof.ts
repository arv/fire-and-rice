/**
 * The painted style's roof, after the peasant hut approved on the `japan`
 * branch: a deep amber thatch that swells outward, ragged at the eaves,
 * under a great ridge beam that sweeps up past both gables into carved
 * blocks, with crossed timbers at each end.
 */
import * as THREE from 'three';
import {paintedMap} from '../paint/surfacePaint.ts';
import type {RoofPart} from '../recipes/types.ts';
import {surfaceMaterial} from './surfaces.ts';

/** Metres of thatch one painting covers. */
const SPAN = 1.5;
const THICK = 0.26;

type Point = [number, number, number];

let materials: {
  straw: THREE.Material;
  under: THREE.Material;
  cut: THREE.Material;
  beam: THREE.Material;
  boards: THREE.Material;
} | null = null;

function thatchMaterials(): NonNullable<typeof materials> {
  const lambert = (map: THREE.Texture): THREE.Material =>
    new THREE.MeshLambertMaterial({map, side: THREE.DoubleSide});
  materials ??= {
    straw: new THREE.MeshLambertMaterial({
      map: paintedMap('thatch', 0xe0a63e),
      // Over white, so the amber stands off the dark ground.
      color: new THREE.Color(1.55, 1.35, 1.05),
      side: THREE.DoubleSide,
      emissive: 0x3a2408,
    }),
    under: lambert(paintedMap('thatch', 0x573b17, 3)),
    cut: lambert(paintedMap('thatch', 0xe6b558, 5)),
    beam: lambert(paintedMap('timber', 0xc2742c, 7)),
    boards: lambert(paintedMap('planks', 0x6c4522, 9)),
  };
  return materials;
}

function mesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.Mesh {
  const result = new THREE.Mesh(geometry, material);
  result.castShadow = true;
  result.receiveShadow = true;
  return result;
}

/** A sheet through rows of points, with a UV for each. */
function skin(
  rows: Point[][],
  uv: (i: number, j: number) => [number, number],
  material: THREE.Material,
): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const across = rows[0]!.length;
  rows.forEach((row, i) => {
    row.forEach((point, j) => {
      positions.push(...point);
      uvs.push(...uv(i, j));
    });
  });
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j + 1 < across; j++) {
      const a = i * across + j;
      const b = a + across;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  );
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return mesh(geometry, material);
}

/** A round timber from one point to another, thinner at its far end. */
export function timberBetween(
  from: Point,
  to: Point,
  thick: number,
  material: THREE.Material,
  taper = 0.8,
): THREE.Mesh {
  const a = new THREE.Vector3(...from);
  const along = new THREE.Vector3(...to).sub(a);
  const geometry = new THREE.CylinderGeometry(
    (thick * taper) / 2,
    thick / 2,
    along.length(),
    7,
  ).translate(0, along.length() / 2, 0);
  const result = mesh(geometry, material);
  result.position.copy(a);
  result.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    along.normalize(),
  );
  return result;
}

/** The ridge runs along x, as on every RoofPart. */
export function buildSweptRoof(part: RoofPart): THREE.Group {
  const [length, depth, rise] = part.size;
  const half = depth / 2;
  const end = length / 2;
  const m = thatchMaterials();
  const group = new THREE.Group();

  /** 0 in the middle of the ridge, 1 at either gable, curving up. */
  const flare = (x: number): number => (x / end) ** 2;
  const ridge = (x: number): number => rise + 0.22 * flare(x);
  const wobble = (a: number, b: number): number => {
    const n = Math.sin(a * 91.7 + b * 47.3) * 4375.85;
    return n - Math.floor(n) - 0.5;
  };
  /** From eave (t = 0) to ridge (t = 1) on one side (±1). */
  const slope = (t: number, x: number, side: number, lift: number): Point => {
    const eave = 0.1 * flare(x);
    const swell = Math.sin(Math.PI * t) * 0.14;
    const lump = lift > 0 && t < 0.97 ? wobble(x + side, t) * 0.05 : 0;
    return [
      x,
      eave + (ridge(x) - eave) * t ** 0.92 + lift + lump * 0.6,
      side * (half * (1 - t) + swell + lump),
    ];
  };

  const xs = Array.from({length: 13}, (_, i) => -end + (length * i) / 12);
  const ts = Array.from({length: 9}, (_, j) => j / 8);
  const climb = (t: number): number => (t * Math.hypot(half, rise)) / SPAN;
  const along = (x: number): number => x / SPAN;

  const tufts: number[] = [];
  const tuftUv: number[] = [];
  const tuft = (a: Point, b: Point, tip: Point): void => {
    tufts.push(...a, ...b, ...tip);
    tuftUv.push(along(a[0]), 0.4, along(b[0]), 0.4, along(tip[0]), 0.1);
  };

  for (const side of [-1, 1]) {
    for (const [lift, material] of [
      [THICK, m.straw],
      [0, m.under],
    ] as const) {
      group.add(
        skin(
          xs.map(x => ts.map(t => slope(t, x, side, lift))),
          (i, j) => [along(xs[i]!), climb(ts[j]!)],
          material,
        ),
      );
    }
    // The cut faces: along the eave, and up both gables.
    group.add(
      skin(
        xs.map(x => [slope(0, x, side, 0), slope(0, x, side, THICK)]),
        (i, j) => [along(xs[i]!), (j * THICK) / SPAN],
        m.under,
      ),
    );
    for (const x of [-end, end]) {
      group.add(
        skin(
          ts.map(t => [slope(t, x, side, 0), slope(t, x, side, THICK)]),
          (i, j) => [climb(ts[i]!), (j * THICK) / SPAN],
          m.cut,
        ),
      );
    }
    // Straw hanging ragged from the eaves.
    const count = Math.round(length / 0.09);
    for (let n = 0; n < count; n++) {
      const x = -end + (length * (n + 0.5)) / count;
      const roll = wobble(n, side) + 0.5;
      const [, y, z] = slope(0, x, side, THICK * 0.45);
      tuft(
        [x - 0.07, y + 0.06, z],
        [x + 0.07, y + 0.06, z],
        [x + (roll - 0.5) * 0.09, y - 0.1 - roll * 0.14, z + side * 0.06],
      );
    }
  }
  const fringe = new THREE.BufferGeometry();
  fringe.setAttribute('position', new THREE.Float32BufferAttribute(tufts, 3));
  fringe.setAttribute('uv', new THREE.Float32BufferAttribute(tuftUv, 2));
  fringe.computeVertexNormals();
  group.add(mesh(fringe, m.straw));

  // Boarded gables, set in under the thatch.
  for (const x of [-end + 0.28, end - 0.28]) {
    const outline = ts.map(t => slope(t, x, 1, 0));
    const rows = outline.map(([, y, z]): Point[] => [
      [x, y, z * 0.96],
      [x, y, -z * 0.96],
    ]);
    group.add(
      skin(
        rows,
        (i, j) => [rows[i]![j]![2] / SPAN, rows[i]![j]![1] / SPAN],
        m.boards,
      ),
    );
  }

  // The great ridge beam, carrying on and up past both gables.
  const past = 0.34;
  const spine = Array.from({length: 11}, (_, i) => {
    const x = (-1 + i / 5) * (end + past);
    const inside = Math.max(-end, Math.min(end, x));
    const over = Math.abs(x - inside);
    return new THREE.Vector3(x, ridge(inside) + THICK + 0.04 + over * 0.6, 0);
  });
  group.add(
    mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(spine),
        30,
        0.1,
        9,
        false,
      ),
      m.beam,
    ),
  );
  const dark = surfaceMaterial('charred');
  for (const tip of [spine[0]!, spine.at(-1)!]) {
    const block = mesh(new THREE.BoxGeometry(0.2, 0.25, 0.25), dark);
    block.position.copy(tip);
    group.add(block);
  }
  // Lashings that hold the beam down.
  for (const x of [-end * 0.55, 0, end * 0.55]) {
    const tie = mesh(new THREE.BoxGeometry(0.07, 0.24, 0.38), dark);
    tie.position.set(x, ridge(x) + THICK - 0.02, 0);
    group.add(tie);
  }
  // Barge timbers up each gable, crossing into horns above the ridge.
  for (const x of [-end - 0.05, end + 0.05]) {
    for (const side of [-1, 1]) {
      const [, y0, z0] = slope(0.02, Math.sign(x) * end, side, THICK + 0.03);
      const top = ridge(end) + THICK;
      group.add(
        timberBetween(
          [x, y0, z0],
          [x + Math.sign(x) * 0.12, top + 0.52, -side * 0.38],
          0.15,
          m.beam,
          0.45,
        ),
      );
    }
  }
  return group;
}
