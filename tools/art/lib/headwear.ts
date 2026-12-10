/**
 * What goes on a villager's head, made in code: the plaited straw hat and the
 * cloth tied over the crown. Both are measured from the head's joint, on a
 * skull that reaches 0.22 m above it.
 */
import * as THREE from 'three';
import {Sheet, stuff, type Point} from './cloth.ts';

/** A straw hat's shape, in metres. */
export interface Kasa {
  kind: 'kasa';
  radius: number;
  height: number;
  /** 0 is a plain cone; more bows its sides out, to a bowl at 1. */
  bow?: number;
  /** Tints the straw, which is a strong yellow of its own. */
  colour?: number;
  /** Bleached by the weather: `colour` as it is, without the yellow. */
  bleached?: boolean;
}

/** A cloth over the crown, knotted behind. */
export interface HeadCloth {
  kind: 'headcloth';
  colour: number;
  /** Only a band round the brow. */
  band?: boolean;
}

/** A cloth over head and neck, open at the face, with a band round the brow. */
export interface Hood {
  kind: 'hood';
  colour: number;
  band: number;
}

/** A foot soldier's war hat: smooth lacquer, with a band round its rim and a
 * boss on top in the owner's colour. */
export interface Jingasa {
  kind: 'jingasa';
  radius: number;
  height: number;
  colour: number;
}

/** What stands up on the brow of a lord's helmet, in gilt. */
export interface Crest {
  kind: 'crest';
  shape: 'moon' | 'antlers' | 'rays';
}

export type Headwear = Kasa | HeadCloth | Hood | Crest | Jingasa;

const BONELESS = [[0, 1]] as const;
const TAU = Math.PI * 2;

const shade = (hex: number, k: number): THREE.Color =>
  new THREE.Color(hex).multiplyScalar(k);

const smooth = (a: number, b: number, x: number): number =>
  THREE.MathUtils.smoothstep(x, a, b);

/** How high the brim stands over the head's joint. */
const BRIM = 0.135;

function kasa({
  radius,
  height,
  bow = 0.25,
  colour,
  bleached,
}: Kasa): THREE.Object3D {
  const straw = colour ?? 0xfff3d6;
  const around = 24;
  const courses = 5;
  const over = new Sheet();
  const point = (t: number, i: number, drop: number, dark: number): Point => {
    const a = (i / around) * TAU;
    // Split bamboo runs from the tip to the brim under the straw.
    const rib = i % 3 === 0 ? 1 : 0;
    const r = radius * t;
    const up = height * (1 - t ** (1 + bow * 1.6));
    const k =
      (0.72 + 0.32 * (1 - smooth(0.1, 0.95, t))) * (rib ? 0.8 : 1) * dark;
    return {
      at: new THREE.Vector3(
        Math.sin(a) * r,
        BRIM + up + rib * 0.004 - drop,
        Math.cos(a) * r,
      ),
      colour: shade(straw, k),
      weights: BONELESS,
      uv: [(a / TAU) * 6, t * radius * 3],
    };
  };
  const ring = (t: number, drop = 0, dark = 1): Point[] =>
    Array.from({length: around}, (_, i) => point(t, i, drop, dark));
  // Each course of plait lies a little over the one below it.
  const rows: Point[][] = [ring(1, 0.014, 0.55), ring(1, 0, 0.78)];
  for (let c = courses - 1; c > 0; c--) {
    const t = c / courses;
    rows.push(ring(t + 0.012, 0.002, 0.74), ring(t, -0.004, 1.06));
  }
  rows.push(ring(0.06, -0.006, 0.6), ring(0.001, -0.012, 0.55));
  over.rows(rows, true);
  // The dark inside, seen from below.
  const inside = new Sheet();
  inside.rows(
    [ring(0.02, 0.02, 0.3), ring(0.45, 0.02, 0.34), ring(1, 0.014, 0.42)],
    true,
  );
  const group = new THREE.Group();
  for (const sheet of [over, inside]) {
    group.add(
      new THREE.Mesh(sheet.geometry(), stuff(bleached ? 'cloth' : 'straw')),
    );
  }
  // The cord under the chin.
  const cords = new Sheet();
  const cord = shade(0x4a2c20, 1);
  for (const side of [-1, 1]) {
    const run = [
      [0.095, 0.14, 0.02],
      [0.09, 0.04, 0.045],
      [0.052, -0.032, 0.1],
      [0, -0.064, 0.097],
    ].map(([x, y, z]) => new THREE.Vector3(x! * side, y!, z!));
    const flat = (p: THREE.Vector3, d: number): Point => ({
      at: new THREE.Vector3(p.x, p.y, p.z + d),
      colour: cord,
      weights: BONELESS,
    });
    const rows2 = run.map(p => [flat(p, -0.008), flat(p, 0.008)]);
    cords.rows(side < 0 ? rows2 : rows2.toReversed());
    cords.rows(side < 0 ? rows2.toReversed() : rows2);
  }
  group.add(new THREE.Mesh(cords.geometry(), stuff('cloth')));
  return group;
}

/** A skull is squarer than a circle. */
const square = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.72;
/** And narrower from ear to ear than from brow to nape (head.ts): how much
 * of a cloth's reach to the front is its reach to the side, at a height over
 * the head's joint. Down at the collar it is as wide as it is deep. */
const narrow = (y: number): number => 1 - 0.21 * smooth(-0.05, 0.01, y);

function headCloth({colour, band}: HeadCloth): THREE.Object3D {
  const sheet = new Sheet();
  const around = 18;
  const low = 0.098;
  const top = band ? 0.152 : 0.236;
  const ring = (y: number, out: number, dark: number): Point[] =>
    Array.from({length: around}, (_, i) => {
      const a = (i / around) * TAU;
      const back = (1 - Math.cos(a)) / 2;
      // Lower behind than over the brow.
      const h =
        y +
        (0.044 * (1 - back) - 0.05 * back) *
          (1 - smooth(low, band ? 0.3 : top, y));
      const up = Math.max(0, (h - 0.11) / 0.136);
      const r = Math.sqrt(Math.max(0.0004, 1 - up * up));
      const fold = Math.sin(a * 5 + y * 40) * 0.0035;
      return {
        at: new THREE.Vector3(
          square(Math.sin(a)) * (0.126 * r + out + fold) * narrow(h),
          h,
          square(Math.cos(a)) * (0.126 * r + out + fold) + 0.006,
        ),
        colour: shade(colour, dark * (1 + fold * 45)),
        weights: BONELESS,
      };
    });
  sheet.rows(
    band
      ? [
          ring(low, 0.004, 0.6),
          ring(low + 0.004, 0.026, 0.8),
          ring(0.128, 0.032, 1.05),
          ring(top, 0.028, 0.95),
          ring(top + 0.004, 0.002, 0.7),
        ]
      : [
          ring(low, 0.003, 0.55),
          ring(low + 0.004, 0.019, 0.8),
          ring(0.128, 0.022, 1),
          ring(0.142, 0.016, 0.78),
          ring(0.18, 0.018, 1),
          ring(0.214, 0.016, 1.06),
          ring(0.234, 0.012, 1.1),
          ring(0.248, -0.002, 1.1),
        ],
    true,
  );
  // The knot and its two ends.
  const tail = (x: number, length: number): void => {
    const rows = [0, 0.5, 1].map(t =>
      [-1, 1].map((s): Point => ({
        at: new THREE.Vector3(
          x * (0.25 + t) + s * (0.012 + 0.014 * t),
          0.07 - length * t,
          -0.135 - 0.04 * Math.sin(t * 2.2),
        ),
        colour: shade(colour, 1 - 0.25 * t),
        weights: BONELESS,
      })),
    );
    sheet.rows(rows);
    sheet.rows(rows.toReversed());
  };
  tail(0.045, 0.1);
  tail(-0.04, 0.13);
  const knot = (dy: number, r: number, dark: number): Point[] =>
    Array.from({length: 8}, (_, i) => {
      const a = (i / 8) * TAU;
      return {
        at: new THREE.Vector3(
          Math.sin(a) * r * 1.3,
          0.072 + dy,
          -0.136 + Math.cos(a) * r,
        ),
        colour: shade(colour, dark),
        weights: BONELESS,
      };
    });
  sheet.rows(
    [knot(-0.02, 0.006, 0.6), knot(0, 0.022, 1), knot(0.02, 0.006, 1.05)],
    true,
  );
  return new THREE.Mesh(sheet.geometry(), stuff('cloth'));
}

function hood({colour, band}: Hood): THREE.Object3D {
  const sheet = new Sheet();
  const around = 22;
  // From one side of the face round behind to the other, and closed over the
  // brow.
  const row = (
    y: number,
    out: number,
    open: number,
    dark: number,
    hex = colour,
  ): Point[] =>
    Array.from({length: around + 1}, (_, i) => {
      const a = open + (i / around) * (TAU - 2 * open);
      const up = Math.max(0, (y - 0.11) / 0.15);
      const r = Math.sqrt(Math.max(0.0004, 1 - up * up));
      const fold = Math.sin(a * 6 + y * 25) * 0.004;
      const back = (1 - Math.cos(a)) / 2;
      return {
        at: new THREE.Vector3(
          square(Math.sin(a)) * (0.128 * r + out + fold) * narrow(y),
          y - (y < 0.12 ? 0.05 * back : 0),
          square(Math.cos(a)) * (0.13 * r + out + fold) + 0.004,
        ),
        colour: shade(hex, dark * (1 + fold * 45)),
        weights: BONELESS,
      };
    });
  const over = [
    // Tucked into the collar, close under the chin, and open round the face.
    row(-0.075, 0.03, 0, 0.55),
    row(-0.05, 0.014, 0, 0.8),
    row(-0.03, 0.02, 0.05, 1),
    row(-0.012, 0.016, 0.62, 0.95),
    row(0.03, 0.024, 0.78, 0.82),
    row(0.07, 0.022, 0.78, 1),
    row(0.112, 0.026, 0.7, 1),
  ];
  sheet.rows(over);
  sheet.rows(
    over.map(r =>
      r.map(p => ({...p, colour: shade(colour, 0.35)})).toReversed(),
    ),
  );
  sheet.rows([
    row(0.112, 0.004, 0, 0.5),
    row(0.114, 0.028, 0, 0.9),
    row(0.17, 0.028, 0, 1),
    row(0.215, 0.026, 0, 1.08),
    row(0.25, 0.022, 0, 1.12),
    row(0.268, -0.002, 0, 1.12),
  ]);
  sheet.rows([
    row(0.118, 0.03, 0, 0.7, band),
    row(0.122, 0.038, 0, 1, band),
    row(0.152, 0.038, 0, 1.05, band),
    row(0.156, 0.028, 0, 0.8, band),
  ]);
  return new THREE.Mesh(sheet.geometry(), stuff('cloth'));
}

const GILT = 0xe8b040;

function crest({shape}: Crest): THREE.Object3D {
  const outlines: THREE.Shape[] = [];
  const add = (points: readonly (readonly [number, number])[]): void => {
    outlines.push(
      new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))),
    );
  };
  if (shape === 'moon') {
    // Two horns, up and out from the brow.
    const arc = (r: number, y: number, a: number): [number, number] => [
      Math.sin(a) * r,
      y - Math.cos(a) * r,
    ];
    const reach = 2.05;
    const n = 14;
    const to = (i: number): number => -reach + (2 * reach * i) / n;
    add([
      ...Array.from({length: n + 1}, (_, i) => arc(0.235, 0.235, to(i))),
      ...Array.from({length: n - 1}, (_, i) =>
        arc(0.2, 0.262, to(n - 1 - i) * 0.98),
      ),
    ]);
  } else if (shape === 'antlers') {
    for (const s of [-1, 1]) {
      const side = (points: readonly (readonly [number, number])[]): void =>
        add(points.map(([x, y]) => [x * s, y] as const));
      side([
        [0.01, 0],
        [0.05, -0.005],
        [0.15, 0.08],
        [0.215, 0.2],
        [0.23, 0.38],
        [0.175, 0.22],
        [0.11, 0.12],
      ]);
      side([
        [0.1, 0.08],
        [0.14, 0.1],
        [0.125, 0.29],
      ]);
      side([
        [0.17, 0.12],
        [0.2, 0.16],
        [0.32, 0.22],
      ]);
    }
  } else {
    for (let i = -3; i <= 3; i++) {
      const a = i * 0.36;
      const long = 0.34 - Math.abs(i) * 0.035;
      const turn = (x: number, y: number): [number, number] => [
        x * Math.cos(a) + y * Math.sin(a),
        y * Math.cos(a) - x * Math.sin(a),
      ];
      add([
        turn(-0.018, 0),
        turn(0.018, 0),
        turn(0.026, long),
        turn(-0.026, long),
      ]);
    }
  }
  const geometry = new THREE.ExtrudeGeometry(outlines, {
    depth: 0.018,
    bevelEnabled: false,
  }).toNonIndexed();
  const at = geometry.getAttribute('position');
  const colours = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    shade(GILT, 0.8 + 1.3 * Math.max(0, at.getY(i))).toArray(colours, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  const mesh = new THREE.Mesh(geometry, stuff('lacquer'));
  // On the front of the helmet, leaning back a little.
  mesh.position.set(0, 0.19, 0.15);
  mesh.rotation.x = -0.12;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

function jingasa(
  {radius, height, colour}: Jingasa,
  team: number,
): THREE.Object3D {
  const around = 24;
  const ring = (t: number, hex: number, dark: number, lift = 0): Point[] =>
    Array.from({length: around}, (_, i) => {
      const a = (i / around) * TAU;
      return {
        at: new THREE.Vector3(
          Math.sin(a) * radius * t,
          BRIM + height * (1 - t ** 1.35) + lift,
          Math.cos(a) * radius * t,
        ),
        colour: shade(hex, dark),
        weights: BONELESS,
      };
    });
  const bowl = new Sheet();
  bowl.rows(
    [
      ring(0.84, colour, 0.8),
      ring(0.6, colour, 0.95),
      ring(0.36, colour, 1.08),
      ring(0.15, colour, 1.15),
    ],
    true,
  );
  bowl.rows(
    [
      ring(0.02, 0x3a2a20, 0.6, -0.02),
      ring(0.45, 0x3a2a20, 0.8, -0.02),
      ring(0.99, 0x3a2a20, 1, -0.012),
    ],
    true,
  );
  const owners = new Sheet();
  owners.rows(
    [
      ring(0.99, 0xffffff, 0.5, -0.014),
      ring(1, 0xffffff, 0.95),
      ring(0.84, 0xffffff, 1.2, 0.004),
      ring(0.83, 0xffffff, 0.6, -0.004),
    ],
    true,
  );
  owners.rows(
    [
      ring(0.16, 0xffffff, 0.6),
      ring(0.15, 0xffffff, 1, 0.01),
      ring(0.001, 0xffffff, 1.2, 0.014),
    ],
    true,
  );
  const group = new THREE.Group();
  group.add(new THREE.Mesh(bowl.geometry(), stuff('lacquer')));
  const own = (stuff('lacquer') as THREE.MeshLambertMaterial).clone();
  own.color.set(team);
  const rim = new THREE.Mesh(owners.geometry(), own);
  rim.userData['team'] = true;
  group.add(rim);
  return group;
}

/** `team` is the colour its owner's parts are shown in here. */
export function buildHeadwear(wear: Headwear, team: number): THREE.Object3D {
  switch (wear.kind) {
    case 'kasa':
      return kasa(wear);
    case 'headcloth':
      return headCloth(wear);
    case 'hood':
      return hood(wear);
    case 'crest':
      return crest(wear);
    case 'jingasa':
      return jingasa(wear, team);
  }
}
