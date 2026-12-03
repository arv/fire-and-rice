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

export type Headwear = Kasa | HeadCloth;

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
      [0.104, 0.14, 0.02],
      [0.1, 0.04, 0.045],
      [0.066, -0.03, 0.075],
      [0, -0.052, 0.088],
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
          square(Math.sin(a)) * (0.126 * r + out + fold),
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

export function buildHeadwear(wear: Headwear): THREE.Object3D {
  return wear.kind === 'kasa' ? kasa(wear) : headCloth(wear);
}
