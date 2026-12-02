/**
 * A few butterflies over the flowery meadow, the one thing that moves on it
 * (the old game had them too). Presentation only: each wanders a small
 * looping path round an anchor picked from the map by hash, so the same map
 * always has them in the same places, and the sim never hears of them. One
 * painted quad, one instanced draw, a few dozen matrix writes a frame.
 *
 * They are true size, 8 cm across, and fly half a metre up, over the
 * flowers: seen close in, a speck of colour at the default camera.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../../protocol/messages.ts';
import {hash2} from '../../shared/math.ts';
import * as Node from '../../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../../sim/ids/terrainIdEnum.ts';
import {inPlayArea} from '../../sim/map.ts';
import {fogged, type Fog} from '../fog.ts';
import {heightAt} from '../heights.ts';
import {patchNoise} from './landscapePlan.ts';

/** At most this many, however big the map. */
const MOST = 24;
/** One for this many tiles of meadow. */
const TILES_EACH = 90;
/** Wingspan and length in tiles: a real one's 8 cm and 6 cm (a tile is 4 m). */
const SPAN = 0.02;
const LENGTH = 0.016;
/** Height over the ground, in tiles: about half a metre, over the flowers. */
const FLIGHT = 0.12;

/** Where one is at time `t` (seconds) and which way it faces: two loops that
 * never quite line up, the heading from their derivatives. */
export function wander(
  ax: number,
  az: number,
  phase: number,
  t: number,
): {x: number; z: number; yaw: number} {
  const x = ax + 1.5 * Math.sin(t * 0.31) + 0.45 * Math.sin(t * 0.83 + phase);
  const vx =
    1.5 * 0.31 * Math.cos(t * 0.31) + 0.45 * 0.83 * Math.cos(t * 0.83 + phase);
  const z = az + 1.5 * Math.cos(t * 0.27 + phase) + 0.45 * Math.cos(t * 0.71);
  const vz =
    -1.5 * 0.27 * Math.sin(t * 0.27 + phase) - 0.45 * 0.71 * Math.sin(t * 0.71);
  return {x, z, yaw: Math.atan2(vx, vz)};
}

/** Whether water lies within a path's reach of the tile: they stay over land. */
function nearWater(map: MapSnapshot, x: number, y: number): boolean {
  for (let ny = y - 3; ny <= y + 3; ny++) {
    for (let nx = x - 3; nx <= x + 3; nx++) {
      if (nx < 0 || ny < 0 || nx >= map.size || ny >= map.size) continue;
      if (map.terrain[ny * map.size + nx] === Terrain.water) return true;
    }
  }
  return false;
}

/** The anchors: tiles of open meadow, thickest where the flowers drift. */
export function butterflyAnchors(map: MapSnapshot): number[] {
  const candidates: number[] = [];
  for (let i = 0; i < map.terrain.length; i++) {
    if (map.terrain[i] !== Terrain.flat || map.node[i] !== Node.none) continue;
    const x = i % map.size;
    const y = (i / map.size) | 0;
    if (!inPlayArea(map, x, y)) continue;
    if (patchNoise(x, y, 9, 71) < 0.45 || hash2(i, 481) < 0.85) continue;
    if (nearWater(map, x, y)) continue;
    candidates.push(i);
  }
  const count = Math.min(
    MOST,
    Math.floor((candidates.length * 7) / TILES_EACH),
  );
  const out: number[] = [];
  for (let k = 0; k < count; k++) {
    out.push(candidates[Math.floor((k / count) * candidates.length)]!);
  }
  return out;
}

function wingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const wing = (sx: number): void => {
    ctx.save();
    ctx.translate(32, 32);
    ctx.scale(sx, 1);
    ctx.beginPath();
    ctx.ellipse(13, -7, 12, 9, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(10, 8, 9, 7, 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  ctx.fillStyle = '#ffffff';
  wing(1);
  wing(-1);
  ctx.fillStyle = 'rgba(70, 45, 15, 0.5)';
  for (const [x, y] of [
    [18, 24],
    [46, 24],
    [21, 41],
    [43, 41],
  ] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#3a3226';
  ctx.beginPath();
  ctx.ellipse(32, 32, 2.6, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Butterflies {
  readonly mesh: THREE.InstancedMesh;
  #map: MapSnapshot;
  #fog: Fog;
  /** Per butterfly: anchor x, z and a phase. */
  #anchors: Float32Array;
  /** Each one's place in the order they take wing in spring, 0..1. */
  #order: Float32Array;
  /** The share on the wing, by the year (seasonLook.ts). */
  #share = 1;
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();

  constructor(map: MapSnapshot, fog: Fog) {
    this.#map = map;
    this.#fog = fog;
    const tiles = butterflyAnchors(map);
    this.#anchors = new Float32Array(tiles.length * 3);
    this.#order = Float32Array.from(tiles, (_, k) => hash2(k, 484));
    tiles.forEach((i, k) => {
      this.#anchors[k * 3] = (i % map.size) + 0.5;
      this.#anchors[k * 3 + 1] = ((i / map.size) | 0) + 0.5;
      this.#anchors[k * 3 + 2] = hash2(i, 482) * 100;
    });
    const geometry = new THREE.PlaneGeometry(SPAN, LENGTH)
      .rotateX(-Math.PI / 2)
      .rotateY(Math.PI);
    const material = fogged(
      new THREE.MeshBasicMaterial({
        map: wingTexture(),
        alphaTest: 0.5,
        side: THREE.DoubleSide,
      }),
      fog,
    );
    this.mesh = new THREE.InstancedMesh(
      geometry,
      material,
      Math.max(1, tiles.length),
    );
    this.mesh.count = tiles.length;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    const colour = new THREE.Color();
    for (let k = 0; k < tiles.length; k++) {
      const r = hash2(k, 483);
      // Meadow whites, sulphur yellows, the odd copper.
      colour.setHex(r < 0.55 ? 0xf5efdc : r < 0.85 ? 0xf2d96a : 0xd98a4a);
      this.mesh.setColorAt(k, colour);
    }
    this.mesh.visible = tiles.length > 0;
  }

  get count(): number {
    return this.mesh.count;
  }

  /** What share of them are about: none in winter, all in summer. */
  setShare(share: number): void {
    this.#share = share;
  }

  frame(nowMs: number): void {
    const n = this.mesh.count;
    for (let k = 0; k < n; k++) {
      const ax = this.#anchors[k * 3]!;
      const az = this.#anchors[k * 3 + 1]!;
      const phase = this.#anchors[k * 3 + 2]!;
      const t = nowMs / 1000 + phase;
      const {x, z, yaw} = wander(ax, az, phase, t);
      if (this.#order[k]! >= this.#share || !this.#fog.hasSeen(x | 0, z | 0)) {
        this.#scale.setScalar(0);
      } else {
        // Wings squeeze to flap.
        this.#scale.set(0.5 + Math.abs(Math.sin(t * 9 + phase)) * 0.6, 1, 1);
      }
      this.#at.set(
        x,
        heightAt(this.#map, x, z) + FLIGHT + Math.sin(t * 1.9) * 0.03,
        z,
      );
      this.#turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw);
      this.mesh.setMatrixAt(
        k,
        this.#matrix.compose(this.#at, this.#turn, this.#scale),
      );
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    const material = this.mesh.material as THREE.MeshBasicMaterial;
    material.map?.dispose();
    material.dispose();
    this.mesh.dispose();
  }
}
