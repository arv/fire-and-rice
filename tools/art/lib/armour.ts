/**
 * Armour laid over a dressed villager (dress.ts): a cuirass of bands laced one
 * over another, plates that hang from it over the hips, and plates on the
 * shoulders. The bands are in the owner's colour and are painted as light on
 * lacquer: bright along the upper edge, dark where one goes under the next.
 * The lacing is pale, and is what is seen of it from afar.
 */
import * as THREE from 'three';
import {ARM, hanging, round, tone, TRUNK_Z, type BoneOf} from './bodyShape.ts';
import {settled, type Point, type Sheet, type Weights} from './cloth.ts';

export interface Armour {
  /** The cords, and the edges of the plates. */
  lacing: number;
  /** How far down the arm the shoulder plates reach, in metres. */
  shoulders?: number;
  /** How high over the ground the plates on the hips end. */
  hem: number;
  /** A strap over the left shoulder with a row of powder tubes on it. */
  tubes?: number;
}

const {lerp, smoothstep} = THREE.MathUtils;
const TAU = Math.PI * 2;

type Trunk = readonly (readonly THREE.Vector3[])[];

/** Where the cuirass starts, and how deep one of its bands is. */
const LOW = 1.035;
const BAND = 0.052;
/** Up to the arms it goes all round; over that it is a plate in front and one
 * behind. */
const ROUND_BANDS = 4;
const BANDS = 7;

/** How far the trunk reaches from its middle, `a` round from the front. */
function reachOf(trunk: Trunk): (a: number, y: number) => number {
  const body = trunk.filter(t => t.every(p => Math.abs(p.x) < 0.24));
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  const known = new Map<string, number>();
  return (a, y) => {
    const key = `${a.toFixed(3)},${y.toFixed(3)}`;
    let far = known.get(key);
    if (far === undefined) {
      ray.origin.set(0, y, TRUNK_Z);
      ray.direction.set(Math.sin(a), 0, Math.cos(a));
      far = 0.13;
      for (const [p, q, r] of body) {
        if (ray.intersectTriangle(p!, q!, r!, false, hit)) {
          far = Math.max(far, hit.distanceTo(ray.origin));
        }
      }
      far = Math.min(far, 0.225);
      known.set(key, far);
    }
    return far;
  };
}

export function armour(
  plates: Sheet,
  trim: Sheet,
  wears: Armour,
  trunk: Trunk,
  bone: BoneOf,
): void {
  const reach = reachOf(trunk);
  const stiff = (y: number): Weights =>
    settled([
      [bone('spine_02'), 1 - smoothstep(y, 1.05, 1.25)],
      [bone('spine_03'), smoothstep(y, 1.05, 1.25)],
    ]);
  const onTrunk = (
    a: number,
    y: number,
    out: number,
    colour: THREE.Color,
  ): Point => {
    const r = reach(a, y) + out;
    return {
      at: new THREE.Vector3(Math.sin(a) * r, y, TRUNK_Z + Math.cos(a) * r),
      weights: stiff(y),
      colour,
    };
  };

  /** Some of the cuirass's bands, between two angles. */
  const bands = (
    from: number,
    to: number,
    left: (i: number) => number,
    right: (i: number) => number,
    columns: number,
    closed: boolean,
  ): void => {
    for (let i = from; i < to; i++) {
      const y = LOW + i * BAND;
      const row = (dy: number, out: number, k: number, of?: number): Point[] =>
        Array.from({length: columns + (closed ? 0 : 1)}, (_, c) =>
          onTrunk(
            lerp(left(i), right(i), c / columns),
            y + dy,
            out,
            tone(of ?? 0xffffff, k),
          ),
        );
      plates.rows(
        [
          row(-0.006, 0.012, 0.3),
          row(-0.006, 0.036, 0.5),
          row(0.012, 0.037, 0.95),
          row(BAND - 0.01, 0.03, 1.35),
          row(BAND, 0.012, 1.1),
        ],
        closed,
      );
      // The cords that hold it to the band over it.
      if (i === to - 1 && to === BANDS) continue;
      const cords = Math.round(Math.abs(right(i) - left(i)) / 0.42);
      for (let c = 0; c < cords; c++) {
        const a = lerp(left(i), right(i), (c + 0.5) / cords);
        const cord = (da: number, dy: number, out: number): Point =>
          onTrunk(a + da, y + dy, out, tone(wears.lacing, 1));
        for (const d of [-0.07, 0.07]) {
          trim.quad(
            cord(d - 0.04, BAND - 0.018, 0.04),
            cord(d + 0.04, BAND - 0.018, 0.04),
            cord(d + 0.04, BAND + 0.012, 0.046),
            cord(d - 0.04, BAND + 0.012, 0.046),
          );
        }
      }
    }
  };
  bands(
    0,
    ROUND_BANDS,
    () => 0,
    () => TAU,
    24,
    true,
  );
  const half = (i: number): number => lerp(1.02, 0.62, (i - 4) / 3);
  for (const middle of [0, Math.PI]) {
    bands(
      ROUND_BANDS,
      BANDS,
      i => middle - half(i),
      i => middle + half(i),
      8,
      false,
    );
    // A pale roll along the top of it.
    const top = LOW + BANDS * BAND;
    const w = half(BANDS - 1);
    const roll = (dy: number, out: number, k: number): Point[] =>
      Array.from({length: 9}, (_, c) =>
        onTrunk(
          middle + lerp(-w, w, c / 8),
          top + dy,
          out,
          tone(wears.lacing, k),
        ),
      );
    trim.rows([
      roll(-0.012, 0.03, 0.7),
      roll(0, 0.042, 1.05),
      roll(0.014, 0.016, 1),
    ]);
  }

  hips(plates, trim, wears, bone);
  if (wears.shoulders) shoulders(plates, trim, wears, wears.shoulders, bone);
  if (wears.tubes) tubes(trim, wears.tubes, onTrunk);
}

/** Seven plates of four bands each, hung from the cuirass on cords. */
function hips(plates: Sheet, trim: Sheet, wears: Armour, bone: BoneOf): void {
  const count = 7;
  const rows = 4;
  const top = 0.965;
  const deep = (top - wears.hem) / rows;
  const place = (a: number, y: number, out: number): THREE.Vector3 => {
    const t = (top - y) / (top - wears.hem);
    return round(a, y, lerp(0.022, 0.105, t) + out);
  };
  const point = (
    a: number,
    y: number,
    out: number,
    hex: number,
    k: number,
  ): Point => {
    const at = place(a, y, out);
    const t = (top - y) / (top - wears.hem);
    return {
      at,
      weights: hanging(bone, at, 0.82 * smoothstep(t, 0, 0.75)),
      colour: tone(hex, k),
    };
  };
  for (let p = 0; p < count; p++) {
    // One in front, over the middle.
    const middle = (p / count) * TAU;
    const wide = (TAU / count) * 0.45;
    for (let r = 0; r < rows; r++) {
      const y = top - (r + 1) * deep;
      const across = (dy: number, out: number, k: number): Point[] =>
        [-1, -0.33, 0.33, 1].map(s =>
          point(middle + s * wide, y + dy, out, 0xffffff, k * (1 - 0.1 * r)),
        );
      const band = [
        across(-0.006, 0, 0.45),
        across(0.006, 0.014, 0.9),
        across(deep - 0.004, 0.006, 1.3),
      ];
      plates.rows(band);
      plates.rows(
        [across(-0.006, -0.004, 0.25), across(deep, -0.004, 0.25)].toReversed(),
      );
      for (const s of [-0.6, 0.6]) {
        const a = middle + s * wide;
        trim.quad(
          point(a - 0.05, y + deep - 0.018, 0.018, wears.lacing, 0.95),
          point(a + 0.05, y + deep - 0.018, 0.018, wears.lacing, 0.95),
          point(a + 0.05, y + deep + 0.014, 0.018, wears.lacing, 1),
          point(a - 0.05, y + deep + 0.014, 0.018, wears.lacing, 1),
        );
      }
    }
    // The lowest has a pale edge.
    const edge = (dy: number, out: number): Point[] =>
      [-1, -0.33, 0.33, 1].map(s =>
        point(middle + s * wide, wears.hem + dy, out, wears.lacing, 0.9),
      );
    trim.rows([edge(-0.008, 0.006), edge(0.012, 0.02)]);
  }
}

/** A plate on the outside of each arm, which is its upper side here. */
function shoulders(
  plates: Sheet,
  trim: Sheet,
  wears: Armour,
  long: number,
  bone: BoneOf,
): void {
  const rows = 4;
  const from = 0.165;
  const deep = long / rows;
  for (const side of [-1, 1]) {
    const name = side > 0 ? 'l' : 'r';
    const weights = settled([
      [bone(`clavicle_${name}`), 0.3],
      [bone(`upperarm_${name}`), 0.7],
    ]);
    const point = (
      x: number,
      s: number,
      out: number,
      hex: number,
      k: number,
    ): Point => {
      // Bowed round the arm, and standing a little off it at the end.
      const a = s * 0.95;
      const r = 0.128 + out + 0.16 * (x - from);
      return {
        at: new THREE.Vector3(
          side * x,
          ARM.y + Math.cos(a) * r,
          ARM.z + Math.sin(a) * r * 1.12,
        ),
        weights,
        colour: tone(hex, k),
      };
    };
    const across = (
      x: number,
      out: number,
      k: number,
      hex = 0xffffff,
    ): Point[] =>
      [-1, -0.6, -0.2, 0.2, 0.6, 1].map(s => point(x, s, out, hex, k));
    const lay = (sheet: Sheet, band: Point[][]): void =>
      sheet.rows(side > 0 ? band : band.toReversed());
    for (let r = 0; r < rows; r++) {
      const x = from + r * deep;
      lay(plates, [
        across(x - 0.004, 0.004, 1.35 - 0.1 * r),
        across(x + deep - 0.01, 0.014, 0.9 - 0.06 * r),
        across(x + deep, 0, 0.45),
      ]);
      lay(plates, [across(x + deep, -0.004, 0.25), across(x, -0.004, 0.25)]);
      if (r === 0) continue;
      for (const s of [-0.7, -0.23, 0.23, 0.7]) {
        const cord = (dx: number, ds: number): Point =>
          point(x + dx, s + ds, 0.02, wears.lacing, 1);
        lay(trim, [
          [cord(-0.016, -0.07), cord(-0.016, 0.07)],
          [cord(0.016, -0.07), cord(0.016, 0.07)],
        ]);
      }
    }
    lay(trim, [
      across(from + long - 0.014, 0.018, 0.95, wears.lacing),
      across(from + long + 0.006, 0.006, 0.8, wears.lacing),
    ]);
  }
}

/** One charge to a tube, so that he need not measure powder in a fight. */
function tubes(
  sheet: Sheet,
  hex: number,
  onTrunk: (a: number, y: number, out: number, colour: THREE.Color) => Point,
): void {
  for (const [a0, a1] of [
    [0.62, -1.25],
    [Math.PI - 0.62, Math.PI + 1.25],
  ] as const) {
    const steps = 12;
    const at = (t: number): [number, number] => [
      lerp(a0, a1, t),
      lerp(1.4, 1.08, t),
    ];
    const line = (dy: number, out: number, k: number): Point[] =>
      Array.from({length: steps + 1}, (_, i) => {
        const [a, y] = at(i / steps);
        return onTrunk(a, y + dy, out, tone(0x6b4426, k));
      });
    const low = line(-0.022, 0.044, 0.8);
    const high = line(0.022, 0.044, 1.1);
    sheet.rows(a1 > a0 ? [low, high] : [high, low]);
    if (a0 > 1) continue;
    for (let i = 1; i < 9; i++) {
      const [a, y] = at(i / 9);
      const w = 0.075;
      const face = (dy: number, k: number): Point[] => [
        onTrunk(a - w, y + dy, 0.044, tone(hex, k * 0.6)),
        onTrunk(a - w * 0.4, y + dy, 0.074, tone(hex, k)),
        onTrunk(a + w * 0.4, y + dy, 0.074, tone(hex, k)),
        onTrunk(a + w, y + dy, 0.044, tone(hex, k * 0.6)),
      ];
      const top = (dy: number): Point[] =>
        face(dy, 0.5).map(p => ({...p, colour: tone(0x3a2418, 1)}));
      sheet.rows([face(-0.045, 0.75), face(0.03, 1.1)]);
      sheet.rows([top(0.03), top(0.045)]);
    }
  }
}
