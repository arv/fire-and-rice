/**
 * The ground the crowd walks on and the people walking it: a square grid
 * with hills, some trees and buildings for scale, and walkers who wander
 * between towns. Nothing here is the game's; it only has to be the same size
 * and the same every run.
 */
import * as THREE from 'three';

export const MAP = 160;

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TOWNS: [number, number][] = [
  [48, 52],
  [112, 46],
  [54, 114],
  [110, 108],
];

const heights = buildHeights();

function buildHeights(): Float32Array {
  const rand = rng(7);
  const lattice = Array.from({length: 33 * 33}, () => rand());
  const noise = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const at = (i: number, j: number) => lattice[(j % 33) * 33 + (i % 33)]!;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx;
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
    return a + (b - a) * sy;
  };
  const h = new Float32Array((MAP + 1) * (MAP + 1));
  for (let z = 0; z <= MAP; z++) {
    for (let x = 0; x <= MAP; x++) {
      const n = noise(x / 22, z / 22) * 0.75 + noise(x / 8, z / 8) * 0.25;
      // Flat valley floors, hills above them; flatter still in the towns.
      let rise = Math.max(0, n - 0.42) * 14;
      for (const [tx, tz] of TOWNS) {
        const d = Math.hypot(x - tx, z - tz);
        rise *= Math.min(1, Math.max(0.15, (d - 8) / 14));
      }
      h[z * (MAP + 1) + x] = rise;
    }
  }
  return h;
}

const corner = (x: number, z: number): number => heights[z * (MAP + 1) + x]!;

/** Height of the ground, matching the terrain's triangles exactly. */
export function heightAt(x: number, z: number): number {
  const xi = Math.min(MAP - 1, Math.max(0, Math.floor(x)));
  const zi = Math.min(MAP - 1, Math.max(0, Math.floor(z)));
  const fx = x - xi;
  const fz = z - zi;
  if (fx + fz <= 1) {
    const a = corner(xi, zi);
    return a + (corner(xi + 1, zi) - a) * fx + (corner(xi, zi + 1) - a) * fz;
  }
  const d = corner(xi + 1, zi + 1);
  return (
    d +
    (corner(xi, zi + 1) - d) * (1 - fx) +
    (corner(xi + 1, zi) - d) * (1 - fz)
  );
}

export function buildTerrain(): THREE.Group {
  const group = new THREE.Group();
  const rand = rng(11);
  const positions = new Float32Array(MAP * MAP * 18);
  const colors = new Float32Array(MAP * MAP * 18);
  const color = new THREE.Color();
  let at = 0;
  for (let z = 0; z < MAP; z++) {
    for (let x = 0; x < MAP; x++) {
      const tris = [
        [x, z, x, z + 1, x + 1, z],
        [x + 1, z, x, z + 1, x + 1, z + 1],
      ];
      const h = corner(x, z);
      color
        .setHex(h > 3.2 ? 0x8a8578 : h > 1.4 ? 0x67804a : 0x7d9a52)
        .multiplyScalar(0.94 + rand() * 0.12);
      for (const t of tris) {
        for (let v = 0; v < 3; v++) {
          const vx = t[v * 2]!;
          const vz = t[v * 2 + 1]!;
          positions.set([vx, corner(vx, vz), vz], at);
          color.toArray(colors, at);
          at += 3;
        }
      }
    }
  }
  const ground = new THREE.BufferGeometry();
  ground.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  ground.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  ground.computeVertexNormals();
  const mesh = new THREE.Mesh(
    ground,
    new THREE.MeshLambertMaterial({vertexColors: true}),
  );
  mesh.receiveShadow = true;
  group.add(mesh);
  group.add(
    scatter(
      new THREE.ConeGeometry(0.55, 1.7, 7).translate(0, 0.85, 0),
      0x3f6140,
      1800,
      (x, z) => heightAt(x, z) > 1,
      rand,
    ),
    scatter(
      new THREE.BoxGeometry(2.4, 1.2, 1.8).translate(0, 0.6, 0),
      0x9a7a5a,
      90,
      (x, z) => TOWNS.some(([a, b]) => Math.hypot(x - a, z - b) < 17),
      rand,
    ),
  );
  return group;
}

function scatter(
  geometry: THREE.BufferGeometry,
  color: number,
  count: number,
  fits: (x: number, z: number) => boolean,
  rand: () => number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshLambertMaterial({color}),
    count,
  );
  const m = new THREE.Matrix4();
  let n = 0;
  for (let tries = 0; n < count && tries < count * 60; tries++) {
    const x = 1 + rand() * (MAP - 2);
    const z = 1 + rand() * (MAP - 2);
    if (!fits(x, z)) continue;
    m.makeRotationY(rand() * 6.3).setPosition(x, heightAt(x, z), z);
    mesh.setMatrixAt(n++, m);
  }
  mesh.count = n;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export const CLIP_WALK = 0;
export const CLIP_CARRY = 1;
export const CLIP_IDLE = 2;
export const CLIP_NAMES = ['walk', 'carry', 'idle'] as const;
const CLIP_SECONDS = [1, 1, 2];

/** Seconds a change of clip is blended over. */
const FADE = 0.2;

/** Tiles walked in one cycle of the walk clip, so feet do not slide. */
const STRIDE = 0.8;

export const GOOD_KINDS = 5;
export const TINTS = [0x3d5a8c, 0xa0463c, 0xb98c3a, 0x4f7d5c];

export interface Person {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  tx: number;
  tz: number;
  home: number;
  /** Seconds left standing still. */
  rest: number;
  clip: number;
  /** Cycles through the current clip. */
  phase: number;
  fadeClip: number;
  fadePhase: number;
  /** Weight left on the clip being faded from. */
  fade: number;
  /** Index into the good kinds, or -1 with empty hands. */
  good: number;
  tint: number;
}

export function createPeople(count: number): Person[] {
  const rand = rng(1234);
  return Array.from({length: count}, (_, i) => {
    // Most people are about their town; the rest are on the roads between.
    const home = i % 10 < 7 ? i % TOWNS.length : -1;
    const [x, z] = spot(home, rand);
    const good = rand() < 0.4 ? Math.floor(rand() * GOOD_KINDS) : -1;
    const [tx, tz] = spot(home, rand);
    return {
      x,
      y: heightAt(x, z),
      z,
      yaw: Math.atan2(tx - x, tz - z),
      speed: 0.9 + rand() * 0.5,
      tx,
      tz,
      home,
      rest: 0,
      clip: good < 0 ? CLIP_WALK : CLIP_CARRY,
      phase: rand(),
      fadeClip: 0,
      fadePhase: 0,
      fade: 0,
      good,
      tint: i % TINTS.length,
    };
  });
}

function spot(home: number, rand: () => number): [number, number] {
  if (home < 0) return [4 + rand() * (MAP - 8), 4 + rand() * (MAP - 8)];
  const [x, z] = TOWNS[home]!;
  const r = Math.sqrt(rand()) * 17;
  const a = rand() * Math.PI * 2;
  return [x + Math.cos(a) * r, z + Math.sin(a) * r];
}

const stepRand = rng(99);

export function stepPeople(people: Person[], dt: number): void {
  for (const p of people) {
    const moving = p.rest <= 0;
    if (!moving) {
      p.rest -= dt;
    } else {
      const dx = p.tx - p.x;
      const dz = p.tz - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.3) {
        [p.tx, p.tz] = spot(p.home, stepRand);
        if (stepRand() < 0.35) p.rest = 1 + stepRand() * 3;
      } else {
        const step = Math.min(d, p.speed * dt);
        p.x += (dx / d) * step;
        p.z += (dz / d) * step;
        p.y = heightAt(p.x, p.z);
        p.yaw = Math.atan2(dx, dz);
      }
    }
    const wanted = p.rest > 0 ? CLIP_IDLE : p.good < 0 ? CLIP_WALK : CLIP_CARRY;
    if (wanted !== p.clip) {
      p.fadeClip = p.clip;
      p.fadePhase = p.phase;
      p.fade = 1;
      p.clip = wanted;
    }
    p.phase +=
      p.clip === CLIP_IDLE
        ? dt / CLIP_SECONDS[p.clip]!
        : (p.speed * dt) / STRIDE;
    p.phase %= 1;
    p.fade = Math.max(0, p.fade - dt / FADE);
  }
}
