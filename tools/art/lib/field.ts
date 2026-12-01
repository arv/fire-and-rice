/**
 * A paddy's ground and crop, built by code. The pack's grass and rice pieces
 * read as lawn from the game camera and its blocks as boxes, so the banks are
 * ridges of earth with a grassed top that slope into the ground and into the
 * beds, a little uneven as dug by hand, and the rice is hills of a few leaves
 * each, planted in rows.
 *
 * The ground is drawn in flat facets, as the pack is. The leaves are lit as
 * if they faced the sky, as grass is, and are drawn from both sides.
 */
import * as THREE from 'three';
import type {FieldPart, PlantRows, Rect, Ridge} from '../recipes/types.ts';

const RADIANS = Math.PI / 180;
/** The banks' feet go this far under the ground, for ground that is not
 * quite level. */
const SUNK = 0.05;
/** A bank is cut into stations about this far apart along it. */
const STATION = 0.34;
/** The bed's squares, for its patches of colour. */
const BED_CELL = 0.55;

type Field = FieldPart['field'];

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

/** Positions, normals and colours, grown triangle by triangle. */
class Sheet {
  positions: number[] = [];
  normals: number[] = [];
  colours: number[] = [];
  indices: number[] = [];

  vertex(
    x: number,
    y: number,
    z: number,
    colour: THREE.Color,
    normal: THREE.Vector3 = UP,
  ): number {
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
    g.setIndex(this.indices);
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** A colour a little lighter or darker, for patchiness. */
function shade(base: THREE.Color, by: number): THREE.Color {
  return base.clone().multiplyScalar(1 + by);
}

/** One bank, its ends sloping down as its sides do. */
function ridge(
  sheet: Sheet,
  {from, to, top, base, height}: Ridge,
  grass: THREE.Color,
  earth: THREE.Color,
  rng: () => number,
): void {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const length = Math.hypot(dx, dz);
  const along = [dx / length, dz / length] as const;
  const across = [-along[1], along[0]] as const;
  const run = (base - top) / 2;
  // From one foot to the other, past both ends by the slope's run.
  const span = length + run * 2;
  const stations = Math.max(2, Math.ceil(span / STATION) + 1);
  const wet = shade(earth, -0.3);
  const rows: number[][] = [];
  for (let i = 0; i < stations; i++) {
    const s = (i / (stations - 1)) * span - run;
    // The ends come down to the ground.
    const end = Math.min(1, (s + run) / run, (length + run - s) / run);
    const inner = i === 0 || i === stations - 1 ? 0 : 1;
    const h = Math.max(0, end) * height * (1 + (rng() - 0.5) * 0.18 * inner);
    const half = (top / 2) * (1 + (rng() - 0.5) * 0.3 * inner) * end;
    const foot = base / 2 + (rng() - 0.5) * 0.08 * inner;
    const cx = from[0] + along[0] * s;
    const cz = from[1] + along[1] * s;
    const green = shade(grass, (rng() - 0.5) * 0.22);
    const side = earth.clone().lerp(grass, 0.35 + rng() * 0.3);
    // Foot, half way up, top edge, on each side; the top edge is the grass.
    const profile: [number, number, THREE.Color][] = [
      [-foot, -SUNK, wet],
      [-(half + foot) / 2, h * 0.55, side],
      [-half, h, green],
      [half, h, green],
      [(half + foot) / 2, h * 0.55, side],
      [foot, -SUNK, earth],
    ];
    rows.push(
      profile.map(([off, y, colour]) =>
        sheet.vertex(cx + across[0] * off, y, cz + across[1] * off, colour),
      ),
    );
  }
  for (let i = 0; i + 1 < rows.length; i++) {
    const a = rows[i]!;
    const b = rows[i + 1]!;
    for (let k = 0; k + 1 < a.length; k++) {
      sheet.quad(a[k]!, a[k + 1]!, b[k + 1]!, b[k]!);
    }
  }
}

/** The terrace's bank below the floor, all round: earth, grassed in
 * patches, sloping out and down. */
function skirt(
  sheet: Sheet,
  {half, run, depth}: NonNullable<Field['skirt']>,
  grass: THREE.Color,
  earth: THREE.Color,
  rng: () => number,
): void {
  const along = 12;
  // Gentle and grassed at the top, where it shows on a gentle slope;
  // steeper and bare further down.
  const rings = [
    [half, -SUNK, 0.75],
    [half + run * 0.65, -0.45, 0.5],
    [half + run, -depth, 0.1],
  ] as const;
  // Corner to corner round the square, the last point closing it.
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;
  const grid: number[][] = rings.map(([h, y, green], r) => {
    const row: number[] = [];
    for (let c = 0; c < 4; c++) {
      const [ax, az] = corners[c]!;
      const [bx, bz] = corners[(c + 1) % 4]!;
      for (let i = 0; i < along; i++) {
        const t = i / along;
        const colour = shade(
          earth.clone().lerp(grass, green + (rng() - 0.5) * 0.3),
          (rng() - 0.5) * 0.15,
        );
        row.push(
          sheet.vertex(
            (ax + (bx - ax) * t) * h,
            y + (r === 1 ? (rng() - 0.5) * 0.1 : 0),
            (az + (bz - az) * t) * h,
            colour,
          ),
        );
      }
    }
    return row;
  });
  const n = along * 4;
  for (let r = 0; r + 1 < grid.length; r++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      sheet.quad(
        grid[r]![i]!,
        grid[r]![j]!,
        grid[r + 1]![j]!,
        grid[r + 1]![i]!,
      );
    }
  }
}

/** A bed of mud in patches, flat at its height. */
function bed(
  sheet: Sheet,
  [west, east, north, south]: Rect,
  height: number,
  colour: THREE.Color,
  rng: () => number,
): void {
  const nx = Math.max(1, Math.round((east - west) / BED_CELL));
  const nz = Math.max(1, Math.round((south - north) / BED_CELL));
  const grid: number[][] = [];
  for (let j = 0; j <= nz; j++) {
    const row: number[] = [];
    for (let i = 0; i <= nx; i++) {
      row.push(
        sheet.vertex(
          west + ((east - west) * i) / nx,
          height,
          north + ((south - north) * j) / nz,
          shade(colour, (rng() - 0.5) * 0.3),
        ),
      );
    }
    grid.push(row);
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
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

/** A leaf from (x, y, z): out along `turn`, leaning `lean` from upright,
 * its tip bowed over by `droop`. Both faces, lit as if they faced the sky. */
function leaf(
  sheet: Sheet,
  [x, y, z]: readonly [number, number, number],
  turn: number,
  lean: number,
  length: number,
  width: number,
  foot: THREE.Color,
  tip: THREE.Color,
  droop: number,
): void {
  const out = [Math.cos(turn), Math.sin(turn)] as const;
  // The leaf's face is across `out`.
  const wide = [-out[1] * (width / 2), out[0] * (width / 2)] as const;
  const face = new THREE.Vector3(out[0], 0, out[1]);
  front.copy(UP).multiplyScalar(0.75).addScaledVector(face, 0.25).normalize();
  back.copy(UP).multiplyScalar(0.75).addScaledVector(face, -0.25).normalize();
  const point = (s: number, a: number): [number, number, number] => [
    x + out[0] * Math.sin(a) * s,
    y + Math.cos(a) * s,
    z + out[1] * Math.sin(a) * s,
  ];
  const sides: [THREE.Vector3, boolean][] = [
    [front, false],
    [back, true],
  ];
  for (const [normal, flip] of sides) {
    const l = sheet.vertex(x - wide[0], y, z - wide[1], foot, normal);
    const r = sheet.vertex(x + wide[0], y, z + wide[1], foot, normal);
    if (droop <= 0) {
      const t = sheet.vertex(...point(length, lean), tip, normal);
      if (flip) sheet.triangle(l, t, r);
      else sheet.triangle(l, r, t);
      continue;
    }
    // Bowed: straight to a knee, then over.
    const [kx, ky, kz] = point(length * 0.6, lean);
    const knee = foot.clone().lerp(tip, 0.6);
    const kl = sheet.vertex(
      kx - wide[0] * 0.6,
      ky,
      kz - wide[1] * 0.6,
      knee,
      normal,
    );
    const kr = sheet.vertex(
      kx + wide[0] * 0.6,
      ky,
      kz + wide[1] * 0.6,
      knee,
      normal,
    );
    const bow = lean + droop;
    const t = sheet.vertex(
      kx + out[0] * Math.sin(bow) * length * 0.4,
      ky + Math.cos(bow) * length * 0.4,
      kz + out[1] * Math.sin(bow) * length * 0.4,
      tip,
      normal,
    );
    if (flip) {
      sheet.quad(l, kl, kr, r);
      sheet.triangle(kl, t, kr);
    } else {
      sheet.quad(l, r, kr, kl);
      sheet.triangle(kl, kr, t);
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
        x0 + i * sx + (rng() - 0.5) * sx * 0.25,
        rows.floor,
        z0 + j * sz + (rng() - 0.5) * sz * 0.2,
      ] as const;
      const turn = rng() * Math.PI * 2;
      if (!standing) {
        if (rows.stubble === undefined) continue;
        for (let b = 0; b < 3; b++) {
          leaf(
            sheet,
            at,
            turn + (b * Math.PI * 2) / 3,
            8 * RADIANS,
            0.09 + rng() * 0.04,
            0.04,
            shade(stubble, -0.25),
            stubble,
            0,
          );
        }
        continue;
      }
      const light = (rng() - 0.5) * 0.16;
      const hillFoot = shade(foot, light);
      const hillTip = shade(tip, light);
      for (let b = 0; b < rows.blades; b++) {
        leaf(
          sheet,
          at,
          turn + (b * Math.PI * 2) / rows.blades + (rng() - 0.5) * 0.8,
          rows.lean * RADIANS * (0.45 + rng() * 0.75),
          rows.height * (0.75 + rng() * 0.35),
          rows.width,
          hillFoot,
          hillTip,
          (rows.droop ?? 0) * RADIANS * (0.6 + rng() * 0.6),
        );
      }
      if (!ears) continue;
      // Heavy ears bowed out from the top of the hill.
      for (let e = 0; e < 3; e++) {
        const t = turn + (e * Math.PI * 2) / 3 + 0.5;
        const h = rows.height * 0.8;
        leaf(
          sheet,
          [at[0] + Math.cos(t) * 0.03, at[1] + h, at[2] + Math.sin(t) * 0.03],
          t,
          65 * RADIANS,
          0.2,
          0.07,
          shade(ears, -0.1),
          shade(ears, 0.08),
          60 * RADIANS,
        );
      }
    }
  }
}

/** Little tufts of grass along the banks' tops and sides. */
function tufts(
  sheet: Sheet,
  ridges: readonly Ridge[],
  share: number,
  grass: THREE.Color,
  rng: () => number,
): void {
  for (const {from, to, top, base, height} of ridges) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const along = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const across = [-along[1]!, along[0]!];
    for (let s = 0.1; s < length; s += 0.22) {
      if (rng() > share) continue;
      // On the top, or part way down a side.
      const off = (rng() - 0.5) * (top + (base - top) * 0.5);
      const y =
        Math.abs(off) <= top / 2
          ? height
          : height * (1 - (Math.abs(off) - top / 2) / ((base - top) / 2));
      const at = [
        from[0] + along[0]! * s + across[0]! * off,
        y - 0.02,
        from[1] + along[1]! * s + across[1]! * off,
      ] as const;
      const blades = 4 + Math.floor(rng() * 3);
      const turn = rng() * Math.PI * 2;
      const colour = shade(grass, (rng() - 0.5) * 0.3);
      for (let b = 0; b < blades; b++) {
        leaf(
          sheet,
          at,
          turn + (b * Math.PI * 2) / blades,
          (25 + rng() * 30) * RADIANS,
          0.12 + rng() * 0.12,
          0.05,
          shade(colour, -0.3),
          shade(colour, 0.15),
          0,
        );
      }
    }
  }
}

const groundMaterial = new THREE.MeshLambertMaterial({
  vertexColors: true,
  flatShading: true,
});
const leafMaterial = new THREE.MeshLambertMaterial({vertexColors: true});

export function buildField({field}: {field: Field}): THREE.Object3D {
  const rng = random(field.seed);
  const grass = new THREE.Color(field.grass);
  const earth = new THREE.Color(field.earth);
  const ground = new Sheet();
  for (const b of field.beds) {
    bed(ground, b.rect, b.height, new THREE.Color(b.colour), rng);
  }
  for (const r of field.ridges) ridge(ground, r, grass, earth, rng);
  if (field.skirt) skirt(ground, field.skirt, grass, earth, rng);
  const leaves = new Sheet();
  for (const rows of field.rows) plants(leaves, rows, rng);
  if (field.tufts > 0) tufts(leaves, field.ridges, field.tufts, grass, rng);
  const group = new THREE.Group();
  const soil = new THREE.Mesh(ground.geometry(), groundMaterial);
  soil.receiveShadow = true;
  soil.castShadow = true;
  group.add(soil);
  if (leaves.indices.length > 0) {
    const crop = new THREE.Mesh(leaves.geometry(), leafMaterial);
    crop.castShadow = true;
    crop.receiveShadow = true;
    group.add(crop);
  }
  return group;
}
