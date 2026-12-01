/**
 * A paddy's ground and crop, built by code. The pack's grass and rice pieces
 * read as lawn from the game camera and its blocks as boxes, so:
 *
 * The ground is one soft sheet, laid over the ground the game draws as a
 * cloth is: every vertex keeps its height over the ground under it, so the
 * field lies at ground level however the land lies. Each plot is a bed of
 * mud, its corners rounded and its edges wandering as if dug by hand, inside
 * low bunds, grassed on top and bare where they go down into the water. Past
 * the outer bunds the sheet goes down under the ground, so the landscape's
 * own grass runs up to them, along an edge that wanders as they do. A dry
 * yard, or a tea field's tilled soil, is a patch of earth the same way.
 *
 * The rice is hills of long leaves that arch out and over, lit as if they
 * faced the sky, as grass is, and drawn from both sides. Tea is clipped
 * hedges, long and rounded, along rows that curve as a hillside's do.
 */
import * as THREE from 'three';
import type {FieldPart, PlantRows, Rect} from '../recipes/types.ts';

const RADIANS = Math.PI / 180;
/**
 * Each vertex's fit to the ground (the game's src/render/art/artMaterial.ts):
 * -1 moves it as a thing standing on the ground, by the ground's height under
 * it over the floor. All of a field is laid on the ground so.
 */
const FIT = 'aFit';
const DRAPED = -1;
/** Past the outer bunds the sheet goes this far under the ground, in metres,
 * where the landscape is drawn over it. */
const UNDER = -0.12;
/** How far past the footprint the sheet reaches. */
const BEYOND = 0.5;
/** The ground sheet's squares. */
const CELL = 0.14;

type Field = FieldPart['field'];
type Ground = Field['ground'];
type Hedges = NonNullable<Field['hedges']>;

/** Numbers that look random, the same each time for a seed. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263) + seed * 1442695;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise, 0..1, about one bump to a unit. */
function noise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed);
  const b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed);
  const d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Distance from a rectangle with rounded corners: below 0 inside. */
function fromRect(
  x: number,
  z: number,
  [west, east, north, south]: Rect,
  round: number,
): number {
  const cx = (west + east) / 2;
  const cz = (north + south) / 2;
  const qx = Math.abs(x - cx) - ((east - west) / 2 - round);
  const qz = Math.abs(z - cz) - ((south - north) / 2 - round);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qz, 0));
  return outside + Math.min(Math.max(qx, qz), 0) - round;
}

/** Positions, normals and colours, grown triangle by triangle. */
class Sheet {
  positions: number[] = [];
  normals: number[] = [];
  colours: number[] = [];
  fits: number[] = [];
  indices: number[] = [];
  /** What `vertex` gives each vertex's fit, unless told. */
  fit = DRAPED;

  vertex(
    x: number,
    y: number,
    z: number,
    colour: THREE.Color,
    normal: THREE.Vector3 = UP,
    fit = this.fit,
  ): number {
    this.fits.push(fit);
    this.positions.push(x, y, z);
    this.normals.push(normal.x, normal.y, normal.z);
    this.colours.push(colour.r, colour.g, colour.b);
    return this.positions.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.indices.push(a, b, c, a, c, d);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(this.positions, 3),
    );
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    g.setAttribute(FIT, new THREE.Float32BufferAttribute(this.fits, 1));
    g.setIndex(this.indices);
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** A colour a little lighter or darker, for patchiness. */
function shade(base: THREE.Color, by: number): THREE.Color {
  return base.clone().multiplyScalar(1 + by);
}

/** What the ground is at a point: its height over the ground, and how much
 * of it is bank (0 in a bed, 1 on a bund's top or beyond), yard, and how far
 * it has gone under the ground past the outer bunds (1 there). */
interface Spot {
  y: number;
  bank: number;
  yard: number;
  out: number;
}

function spot(g: Ground, seed: number, x: number, z: number): Spot {
  // The plots' edges wander by a hand's breadth.
  const wander = (noise(x * 1.4, z * 1.4, seed) - 0.5) * 0.16;
  let plot = Infinity;
  for (const rect of g.plots) {
    plot = Math.min(plot, fromRect(x, z, rect, g.round));
  }
  const d = plot + wander;
  const bank = smoothstep(-0.03, 0.16, d);
  const top =
    g.bank +
    (noise(x * 2.2 + 9, z * 2.2, seed) - 0.5) * 0.05 +
    (noise(x * 6, z * 6, seed + 1) - 0.5) * 0.02;
  let y = g.bed + (top - g.bed) * bank;
  // Past a bund's top the field goes down under the ground, sooner here and
  // later there, so that its edge is the bunds' and not a line.
  const reach =
    0.3 +
    noise(x * 0.9 + 3, z * 0.9, seed) * 0.3 +
    (noise(x * 2.6, z * 2.6 + 8, seed) - 0.5) * 0.14;
  const out = smoothstep(reach, reach + 0.2, d);
  y += (UNDER - y) * out;
  let yard = 0;
  if (g.yard) {
    const e =
      fromRect(x, z, g.yard.rect, 0.6) +
      wander +
      (noise(x * 0.8 + 17, z * 0.8, seed) - 0.5) * 0.8 +
      (noise(x * 2.4, z * 2.4 + 21, seed) - 0.5) * 0.25;
    yard = 1 - smoothstep(-0.35, 0.02, e);
    const flat = g.yard.height + (noise(x * 3, z * 3 + 4, seed) - 0.5) * 0.02;
    y = Math.max(y, UNDER + (flat - UNDER) * yard);
  }
  return {y, bank, yard, out};
}

/** The ground: beds, banks, the yard, and its edge, as one soft sheet. */
function ground(
  sheet: Sheet,
  field: Field,
  colours: {
    grass: THREE.Color;
    earth: THREE.Color;
    mud: THREE.Color;
    trodden: THREE.Color;
  },
): void {
  const g = field.ground;
  const seed = field.seed;
  const reach = g.half + BEYOND;
  const n = Math.ceil((reach * 2) / CELL);
  const step = (reach * 2) / n;
  const wet = shade(colours.mud, -0.25);
  // Grass as the painted ground has it: dark and lush in hollows, sun-dried
  // in patches, never one flat colour.
  const lush = shade(colours.grass, -0.25);
  const dry = colours.grass.clone().lerp(new THREE.Color(0x9a8646), 0.7);
  const grassAt = (x: number, z: number): THREE.Color => {
    const broad = noise(x * 0.9 + 40, z * 0.9, seed);
    const fine = noise(x * 4.5, z * 4.5 + 11, seed + 3);
    const c = lush.clone().lerp(colours.grass, smoothstep(0.15, 0.55, broad));
    c.lerp(dry, smoothstep(0.4, 0.85, broad) * 0.85);
    return shade(c, (fine - 0.5) * 0.5);
  };
  const grid: number[][] = [];
  const colour = new THREE.Color();
  for (let j = 0; j <= n; j++) {
    const row: number[] = [];
    for (let i = 0; i <= n; i++) {
      const x = -reach + i * step;
      const z = -reach + j * step;
      const s = spot(g, seed, x, z);
      const patch = noise(x * 1.8 + 20, z * 1.8, seed);
      const fleck = (noise(x * 7, z * 7, seed + 2) - 0.5) * 0.18;
      // The bed's mud, darker where the water laps it.
      colour.copy(colours.mud).lerp(wet, smoothstep(0.05, 0.3, s.bank));
      // Bare earth where the bank goes down, grass over its top, the grass
      // patchy and worn through in places.
      const grassed = smoothstep(0.45 + patch * 0.3, 0.95, s.bank);
      colour.lerp(
        colours.earth,
        smoothstep(0.25, 0.55, s.bank) * (1 - grassed),
      );
      colour.lerp(grassAt(x, z), grassed);
      // The yard trodden bare, grass growing into its edge.
      colour.lerp(
        colours.trodden,
        smoothstep(0.3, 0.75, s.yard + (patch - 0.5) * 0.3),
      );
      row.push(sheet.vertex(x, s.y, z, shade(colour, fleck)));
    }
    grid.push(row);
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      sheet.quad(
        grid[j]![i]!,
        grid[j + 1]![i]!,
        grid[j + 1]![i + 1]!,
        grid[j]![i + 1]!,
      );
    }
  }
}

const front = new THREE.Vector3();
const back = new THREE.Vector3();

/**
 * A leaf from `at`: out along `turn`, rising at `lean` from upright and
 * arching over by `arch` along its length, from `width` at its foot to a
 * point. Both faces, lit as if they faced the sky.
 */
function leaf(
  sheet: Sheet,
  at: readonly [number, number, number],
  turn: number,
  lean: number,
  arch: number,
  length: number,
  width: number,
  foot: THREE.Color,
  tip: THREE.Color,
  /** Long leaves curve in three stretches; short ones need two. */
  curved = false,
): void {
  const out = [Math.cos(turn), Math.sin(turn)] as const;
  const across = [-out[1] * (width / 2), out[0] * (width / 2)] as const;
  front.set(out[0] * 0.3, 0.9, out[1] * 0.3).normalize();
  back.set(-out[0] * 0.3, 0.9, -out[1] * 0.3).normalize();
  // Three stations along the leaf, each bent further over than the last.
  const points: [number, number, number][] = [[...at]];
  const bends = curved ? [0.45, 0.35, 0.2] : [0.6, 0.4];
  let angle = lean;
  for (const share of bends) {
    const [px, py, pz] = points[points.length - 1]!;
    const s = length * share;
    points.push([
      px + out[0] * Math.sin(angle) * s,
      py + Math.cos(angle) * s,
      pz + out[1] * Math.sin(angle) * s,
    ]);
    angle += arch / bends.length;
  }
  const widths = curved ? [1, 0.85, 0.55, 0] : [1, 0.7, 0];
  const colourAt = (k: number): THREE.Color =>
    foot.clone().lerp(tip, k / (points.length - 1));
  for (const [normal, flip] of [
    [front, false],
    [back, true],
  ] as const) {
    let prev: [number, number] | null = null;
    for (let k = 0; k < points.length; k++) {
      const [px, py, pz] = points[k]!;
      const w = widths[k]!;
      const c = colourAt(k);
      if (w === 0) {
        const t = sheet.vertex(px, py, pz, c, normal);
        if (prev) {
          if (flip) sheet.triangle(prev[0], t, prev[1]);
          else sheet.triangle(prev[0], prev[1], t);
        }
        break;
      }
      const l = sheet.vertex(
        px - across[0] * w,
        py,
        pz - across[1] * w,
        c,
        normal,
      );
      const r = sheet.vertex(
        px + across[0] * w,
        py,
        pz + across[1] * w,
        c,
        normal,
      );
      if (prev) {
        if (flip) sheet.quad(prev[0], l, r, prev[1]);
        else sheet.quad(prev[0], prev[1], r, l);
      }
      prev = [l, r];
    }
  }
}

/** Hills in rows across a bed. */
function plants(sheet: Sheet, rows: PlantRows, rng: () => number): void {
  const [west, east, north, south] = rows.bed;
  const [sx, sz] = rows.spacing;
  const across = Math.floor((east - west - rows.margin * 2) / sx) + 1;
  const along = Math.floor((south - north - rows.margin * 2) / sz) + 1;
  // Centred in the bed.
  const x0 = (west + east) / 2 - ((across - 1) * sx) / 2;
  const z0 = (north + south) / 2 - ((along - 1) * sz) / 2;
  const all = across * along;
  const stand = Math.round(all * (rows.share ?? 1));
  const foot = new THREE.Color(rows.foot);
  const tip = new THREE.Color(rows.tip);
  const ears = rows.ears === undefined ? null : new THREE.Color(rows.ears);
  const stubble = new THREE.Color(rows.stubble ?? 0xb59a5c);
  for (let j = 0; j < along; j++) {
    for (let i = 0; i < across; i++) {
      // Reaped from the north, row by row; or thinned all over.
      const n = j * across + i;
      const standing = rows.reaped ? n >= all - stand : (n * 17) % all < stand;
      const at = [
        x0 + i * sx + (rng() - 0.5) * sx * 0.2,
        rows.floor,
        z0 + j * sz + (rng() - 0.5) * sz * 0.15,
      ] as const;
      const turn = rng() * Math.PI * 2;
      if (!standing) {
        if (rows.stubble === undefined) continue;
        // Cut stalks, a hand high.
        for (let b = 0; b < 4; b++) {
          leaf(
            sheet,
            at,
            turn + (b * Math.PI) / 2,
            (5 + rng() * 10) * RADIANS,
            0,
            0.08 + rng() * 0.05,
            0.035,
            shade(stubble, -0.3),
            stubble,
          );
        }
        continue;
      }
      const light = (rng() - 0.5) * 0.14;
      const hillFoot = shade(foot, light);
      const hillTip = shade(tip, light);
      for (let b = 0; b < rows.blades; b++) {
        // The inner leaves stand up, the outer ones fan out and over.
        const outer = b / Math.max(1, rows.blades - 1);
        leaf(
          sheet,
          at,
          turn + b * 2.4 + (rng() - 0.5) * 0.5,
          rows.lean * RADIANS * (0.25 + outer * 0.75 + (rng() - 0.5) * 0.2),
          rows.arch * RADIANS * (0.5 + outer * 0.6 + rng() * 0.3),
          rows.height * (1.05 - outer * 0.3 + (rng() - 0.5) * 0.15),
          rows.width,
          hillFoot,
          hillTip,
          true,
        );
      }
      if (!ears) continue;
      // Heavy ears bowed out from the top of the hill.
      for (let e = 0; e < 4; e++) {
        const t = turn + e * 1.57 + (rng() - 0.5) * 0.6;
        const h = rows.height * (0.62 + rng() * 0.12);
        leaf(
          sheet,
          [at[0] + Math.cos(t) * 0.02, at[1] + h, at[2] + Math.sin(t) * 0.02],
          t,
          (35 + rng() * 15) * RADIANS,
          (70 + rng() * 25) * RADIANS,
          0.24,
          0.06,
          shade(ears, -0.12),
          shade(ears, 0.1),
        );
      }
    }
  }
}

/** Tufts of grass on the bunds, and longer grass and weeds where the field
 * goes into the ground, where nobody cuts it: it hides the line. */
function tufts(
  sheet: Sheet,
  field: Field,
  grass: THREE.Color,
  rng: () => number,
): void {
  const g = field.ground;
  const reach = g.half + 0.3;
  const dry = grass.clone().lerp(new THREE.Color(0x9a8a4a), 0.5);
  const tries = Math.round(reach * reach * 40);
  for (let k = 0; k < tries; k++) {
    const x = (rng() * 2 - 1) * reach;
    const z = (rng() * 2 - 1) * reach;
    const s = spot(g, field.seed, x, z);
    // On a bund's top, or where the field meets the ground: not in the beds,
    // nor out on the landscape, nor much on the yard.
    const meets = 1 - smoothstep(0.015, 0.09, Math.abs(s.y));
    const onBund = s.bank > 0.85 ? 1 - s.out : 0;
    const edge = s.bank > 0.85 ? meets : 0;
    const place = (onBund * 0.45 + edge * 1.3) * (1 - s.yard * 0.85);
    if (rng() > field.tufts * place) continue;
    const long = edge > onBund;
    const blades = (long ? 6 : 5) + Math.floor(rng() * (long ? 5 : 4));
    const turn = rng() * Math.PI * 2;
    const colour = shade(
      long ? grass.clone().lerp(dry, rng() * 0.8) : grass,
      (rng() - 0.45) * 0.35,
    );
    const tall = long ? 0.22 + rng() * 0.25 : 0.12 + rng() * 0.14;
    const base = Math.max(s.y, 0) - 0.03;
    for (let b = 0; b < blades; b++) {
      leaf(
        sheet,
        [x, base, z],
        turn + b * 2.4,
        (12 + rng() * 40) * RADIANS,
        (20 + rng() * 45) * RADIANS,
        tall * (0.6 + rng() * 0.6),
        long ? 0.05 : 0.045,
        shade(colour, -0.4),
        shade(colour, 0.2),
      );
    }
  }
}

/** The way along a line of points, every `step` metres, with the way it
 * runs there. */
function along(
  line: readonly (readonly [number, number])[],
  step: number,
): {x: number; z: number; dx: number; dz: number; s: number}[] {
  const lengths = [0];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1]!;
    const [bx, bz] = line[i]!;
    lengths.push(lengths[i - 1]! + Math.hypot(bx - ax, bz - az));
  }
  const total = lengths[lengths.length - 1]!;
  const n = Math.max(2, Math.ceil(total / step));
  const out = [];
  let i = 1;
  for (let k = 0; k <= n; k++) {
    const s = (total * k) / n;
    while (i < line.length - 1 && lengths[i]! < s) i++;
    const [ax, az] = line[i - 1]!;
    const [bx, bz] = line[i]!;
    const seg = lengths[i]! - lengths[i - 1]!;
    const t = seg > 0 ? (s - lengths[i - 1]!) / seg : 0;
    out.push({
      x: ax + (bx - ax) * t,
      z: az + (bz - az) * t,
      dx: (bx - ax) / (seg || 1),
      dz: (bz - az) / (seg || 1),
      s,
    });
  }
  return out;
}

/** Across a hedge, from its foot on one side over its top to the other: how
 * far out, and how high, as shares of its half width and height. Clipped
 * nearly flat on top, the shoulders rounded, the sides steep. */
const PROFILE: readonly (readonly [number, number])[] = [
  [-0.97, -0.12],
  ...Array.from({length: 13}, (_, k) => {
    const a = -Math.PI / 2 + (k * Math.PI) / 12;
    const sin = Math.sin(a);
    return [
      Math.sign(sin) * Math.abs(sin) ** 1.2,
      Math.abs(Math.cos(a)) ** 0.25,
    ] as const;
  }),
  [0.97, -0.12],
];

/** A point on the profile, `t` from 0 at one foot to 1 at the other. */
function onProfile(t: number): readonly [number, number] {
  const f = t * (PROFILE.length - 1);
  const i = Math.min(PROFILE.length - 2, Math.floor(f));
  const k = f - i;
  const [ax, ay] = PROFILE[i]!;
  const [bx, by] = PROFILE[i + 1]!;
  return [ax + (bx - ax) * k, ay + (by - ay) * k];
}

/**
 * Tea hedges along their rows, as they are clipped: a dark body, nearly flat
 * on top, cut square at the ends, and over it leaves, small and many, lying
 * out over the top and hanging off the sides, the new ones bright.
 */
function hedges(
  body: Sheet,
  leaves: Sheet,
  h: Hedges,
  seed: number,
  rng: () => number,
): void {
  const dark = new THREE.Color(h.dark);
  const light = new THREE.Color(h.light);
  const flush = new THREE.Color(h.flush);
  const deep = shade(dark, -0.35);
  h.lines.forEach((line, r) => {
    const stations = along(line, 0.12);
    const total = stations[stations.length - 1]!.s;
    let prev: number[] | null = null;
    stations.forEach(({x, z, dx, dz, s}, n) => {
      // Cut square at the ends, the corners a little worn.
      const end = Math.min(1, Math.min(s, total - s) / 0.15);
      const cut = 0.85 + 0.15 * Math.sqrt(1 - (1 - end) ** 2);
      const lump = 1 + (noise(s * 1.3, r * 7, seed) - 0.5) * 0.08;
      const half = (h.width / 2) * cut * lump;
      const high = h.height * cut * lump;
      const ring: number[] = [];
      for (const [across, up] of PROFILE) {
        const c = deep.clone().lerp(dark, smoothstep(-0.1, 0.9, up));
        ring.push(
          body.vertex(
            x - dz * half * across,
            Math.max(-0.12, high * up),
            z + dx * half * across,
            c,
          ),
        );
      }
      if (prev) {
        for (let k = 0; k < ring.length - 1; k++) {
          body.quad(prev[k]!, prev[k + 1]!, ring[k + 1]!, ring[k]!);
        }
      }
      // The cut ends, closed.
      if (n === 0 || n === stations.length - 1) {
        const middle = body.vertex(x, high * 0.4, z, deep);
        for (let k = 0; k < ring.length - 1; k++) {
          if (n === 0) body.triangle(middle, ring[k]!, ring[k + 1]!);
          else body.triangle(middle, ring[k + 1]!, ring[k]!);
        }
      }
      prev = ring;
      // The leaves over this stretch.
      for (let k = 0; k < h.leaves; k++) {
        const t = 0.04 + rng() * 0.92;
        const [across, up] = onProfile(t);
        const side = Math.sign(across);
        const top = up > 0.8;
        const at = [
          x - dz * half * across * 0.97 + dx * (rng() - 0.5) * 0.12,
          Math.max(0.02, high * up + (rng() - 0.3) * 0.03),
          z + dx * half * across * 0.97 + dz * (rng() - 0.5) * 0.12,
        ] as const;
        // Out over the top any way; off a side, outwards.
        const turn = top
          ? rng() * Math.PI * 2
          : Math.atan2(dx * side, -dz * side) + (rng() - 0.5) * 1.4;
        // Clipped: lying flat over the top, close down the sides.
        const lean = top ? 70 + rng() * 20 : 120 + rng() * 30;
        const bright = top
          ? smoothstep(0.35, 0.8, noise(at[0] * 3, at[2] * 3, seed + 5))
          : 0;
        const tone = (rng() - 0.5) * 0.3 + (up - 0.5) * 0.25;
        const base = light.clone().lerp(flush, bright * (0.5 + rng() * 0.5));
        leaf(
          leaves,
          at,
          turn,
          lean * RADIANS,
          (15 + rng() * 25) * RADIANS,
          top ? 0.11 + rng() * 0.06 : 0.08 + rng() * 0.04,
          0.07,
          shade(base, tone - 0.25),
          shade(base, tone + 0.1),
        );
      }
    });
  });
}

const groundMaterial = new THREE.MeshLambertMaterial({vertexColors: true});
const leafMaterial = new THREE.MeshLambertMaterial({vertexColors: true});

export function buildField({field}: {field: Field}): THREE.Object3D {
  const rng = random(field.seed);
  const grass = new THREE.Color(field.grass);
  const earth = new THREE.Color(field.earth);
  const soil = new Sheet();
  ground(soil, field, {
    grass,
    earth,
    mud: new THREE.Color(field.mud),
    trodden: new THREE.Color(field.trodden),
  });
  const leaves = new Sheet();
  for (const rows of field.rows) plants(leaves, rows, rng);
  if (field.tufts > 0) tufts(leaves, field, grass, rng);
  const group = new THREE.Group();
  const geometry = soil.geometry();
  geometry.computeVertexNormals();
  const earthMesh = new THREE.Mesh(geometry, groundMaterial);
  earthMesh.receiveShadow = true;
  earthMesh.castShadow = true;
  group.add(earthMesh);
  if (field.hedges) {
    const bushes = new Sheet();
    hedges(bushes, leaves, field.hedges, field.seed, rng);
    const geometry = bushes.geometry();
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, groundMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (leaves.indices.length > 0) {
    const crop = new THREE.Mesh(leaves.geometry(), leafMaterial);
    crop.castShadow = true;
    crop.receiveShadow = true;
    group.add(crop);
  }
  return group;
}
