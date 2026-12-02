/**
 * A bed of iron-rich sand, built by code, laid on the ground the way a field
 * is (tools/art/lib/field.ts): one soft sheet whose vertices keep their
 * height over the ground under them (`aFit` -1, src/render/art/artMaterial.ts),
 * so it lies on a slope or beside water as it does on flat ground.
 *
 * It has no outline and no rim. Its surface is a few centimetres of low
 * wind-rippled drifts; toward the edge the sheet sinks under the ground, along
 * a line that wanders and breaks into islands, so the terrain's own grass runs
 * up into the sand. The sand is dark grey-brown to charcoal, paler on the
 * drift crests, with a few grains that catch the light and a few thin rust
 * streaks.
 */
import * as THREE from 'three';
import type {SandBed} from '../recipes/landscape.ts';

const FIT = 'aFit';
const DRAPED = -1;

/** The sheet's squares, in metres. */
const CELL = 0.13;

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

/** How far across a ripple a point is, in radians: ripples run along a
 * slowly bending direction, so they are never a grid. */
function phase(x: number, z: number, seed: number): number {
  const drift = noise(x * 0.7 + 5, z * 0.7, seed) - 0.5;
  const bend = (noise(x * 0.5, z * 0.5 + 3, seed + 2) - 0.5) * 3.2;
  const along = x * Math.cos(0.7 + bend * 0.3) + z * Math.sin(0.7 + bend * 0.3);
  return along * 6.5 + drift * 7;
}

/** The surface over the ground at a point, before the edge sinks it:
 * broad low drifts with ripples running across them. */
function surface(x: number, z: number, seed: number, amp = 1): number {
  const drift = noise(x * 0.7 + 5, z * 0.7, seed) - 0.5;
  const swell = noise(x * 1.7, z * 1.7 + 9, seed + 1) - 0.5;
  return (
    0.085 +
    (drift * 0.13 + swell * 0.04 + Math.sin(phase(x, z, seed)) * 0.017) * amp
  );
}

export function sandBed(bed: SandBed): THREE.BufferGeometry {
  const {radius, seed} = bed;
  const sulfur = bed.kind === 'sulfur';
  const amp = sulfur ? 0.45 : 1;
  const scorched = new THREE.Color(0x6a5530);
  const crust = new THREE.Color(0xb8a232);
  const pale = new THREE.Color(0xe6d44e);
  const mouth = new THREE.Color(0x2a2210);
  const reach = radius * 1.25;
  const n = Math.ceil((reach * 2) / CELL);
  const step = (reach * 2) / n;
  const base = new THREE.Color(0x4e5560);
  const charcoal = new THREE.Color(0x2a2d35);
  const crest = new THREE.Color(0x8791a0);
  const glint = new THREE.Color(0xb4b8c0);
  const rust = new THREE.Color(0x7c4a2a);
  const grassEdge = new THREE.Color(0x586238);

  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const fits: number[] = [];
  const softs: number[] = [];
  const live: boolean[] = [];
  const colour = new THREE.Color();
  const normal = new THREE.Vector3();
  const eps = 0.05;
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = -reach + i * step;
      const z = -reach + j * step;
      // Distance to the edge, in units of the radius, with the angle's
      // unevenness and noise so that it is a coast and not a ring.
      const angle = Math.atan2(z, x);
      const wobble =
        0.17 * Math.sin(angle * 2 + seed) +
        0.12 * Math.sin(angle * 3 - seed * 1.7) +
        0.07 * Math.sin(angle * 5 + seed * 2.3);
      const dist = Math.hypot(x, z) / radius;
      const bays = (noise(x * 1.3 + seed, z * 1.3, seed + 4) - 0.5) * 0.34;
      const bites =
        (noise(x * 4.1, z * 4.1 + seed, seed + 6) - 0.5) * 0.22 +
        (noise(x * 9, z * 9 + seed, seed + 7) - 0.5) * 0.2;
      const d = dist - 1 - wobble * 0.7 - bays - bites;
      // 1 in the bed, 0 once the sheet is under the ground.
      const cover = 1 - smoothstep(-0.55, 0.1, d);
      const h = surface(x, z, seed, amp);
      // The surface thins toward the edge but never sinks: it fades out
      // (`aSoft`) into whatever ground is under it, grass or earth, so there
      // is no line where it meets it.
      const y = 0.02 + h * (0.2 + 0.8 * cover);
      positions.push(x, y, z);
      softs.push(smoothstep(0.02, 0.55, cover));
      fits.push(DRAPED);
      live.push(cover > 0.001);

      // Normals from the surface, ignoring the edge's fall, so the light
      // finds the ripples and drifts.
      normal
        .set(
          surface(x - eps, z, seed, amp) - surface(x + eps, z, seed, amp),
          2 * eps,
          surface(x, z - eps, seed, amp) - surface(x, z + eps, seed, amp),
        )
        .normalize();
      normals.push(normal.x, normal.y, normal.z);

      if (sulfur) {
        // Scorched earth round a yellow crust, paler toward a dark mouth.
        const r = dist + (noise(x * 2.2, z * 2.2 + 5, seed + 3) - 0.5) * 0.35;
        colour.copy(scorched).lerp(crust, 1 - smoothstep(0.3, 0.85, r));
        colour.lerp(pale, 1 - smoothstep(0.08, 0.5, r));
        colour.lerp(mouth, 1 - smoothstep(0.07, 0.17, r));
        colour.multiplyScalar(
          1 + (noise(x * 7, z * 7, seed + 8) - 0.5) * 0.3 + (h - 0.085) * 1.5,
        );
        colours.push(colour.r, colour.g, colour.b);
        continue;
      }
      // Colour: charcoal in the hollows, paler on the crests.
      const rise = smoothstep(0.02, 0.17, h);
      const fine = noise(x * 6, z * 6, seed + 8) - 0.5;
      colour.copy(charcoal).lerp(base, 0.35 + rise * 0.65);
      colour.lerp(crest, smoothstep(0.13, 0.19, h) * 0.55);
      // Light on the ripples' crests, shade in their troughs.
      colour.multiplyScalar(
        1 + fine * 0.22 + Math.sin(phase(x, z, seed)) * 0.2,
      );
      // A few thin rust streaks, along the ripples' direction.
      const streak = Math.abs(noise(x * 0.9 + 30, z * 2.6, seed + 11) - 0.5);
      colour.lerp(rust, (1 - smoothstep(0.012, 0.045, streak)) * 0.4 * rise);
      // A few grains that catch the sun, on the crests.
      if (hash(i, j, seed + 13) > 0.97 && cover > 0.6) {
        colour.lerp(glint, 0.22);
      }
      // The edge thins to the dull earth of the ground it lies on.
      colour.lerp(grassEdge, (1 - smoothstep(0.1, 0.6, cover)) * 0.3);
      colours.push(colour.r, colour.g, colour.b);
    }
  }
  const indices: number[] = [];
  const at = (i: number, j: number): number => j * (n + 1) + i;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = at(i, j);
      const b = at(i, j + 1);
      const c = at(i + 1, j + 1);
      const e = at(i + 1, j);
      if (!(live[a] || live[b] || live[c] || live[e])) continue;
      indices.push(a, b, c, a, c, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setAttribute(FIT, new THREE.Float32BufferAttribute(fits, 1));
  g.setAttribute('aSoft', new THREE.Float32BufferAttribute(softs, 1));
  // What artMaterial.ts reads: no texture (the white layer), no owner colour.
  g.setAttribute(
    'aUv',
    new THREE.Float32BufferAttribute(
      new Float32Array((positions.length / 3) * 2),
      2,
    ),
  );
  g.setAttribute(
    'aArt',
    new THREE.Float32BufferAttribute(new Float32Array(positions.length), 3),
  );
  g.setIndex(indices);
  return g;
}
