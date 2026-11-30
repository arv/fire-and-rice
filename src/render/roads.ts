/**
 * Roads and trails, as ribbons from the middle of each paved tile to the
 * middle of each paved neighbour, laid on the ground. A diagonal is joined
 * only where no two straight steps already join the pair.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../protocol/messages.ts';
import {hash2} from '../shared/math.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import {fogged, type Fog} from './fog.ts';
import {heightAt} from './heights.ts';
import {PATH_COLOURS} from './palette.ts';

/** Ribbon widths in tiles, by path level. */
const WIDTH = [0, 0.34, 0.62];
const LIFT = 0.025;
/** Each ribbon half is cut in this many pieces, to follow the ground. */
const PIECES = 2;
/** The neighbours each tile reaches to; the other four reach to it. */
const AHEAD = [
  [1, 0],
  [0, 1],
  [1, 1],
  [-1, 1],
] as const;

export class Roads {
  readonly mesh: THREE.Mesh;
  #map: MapSnapshot;

  constructor(map: MapSnapshot, fog: Fog) {
    this.#map = map;
    this.mesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      fogged(
        new THREE.MeshLambertMaterial({
          vertexColors: true,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
        fog,
      ),
    );
    this.mesh.receiveShadow = true;
    this.rebuild();
  }

  rebuild(): void {
    const map = this.#map;
    const {size} = map;
    const positions: number[] = [];
    const colours: number[] = [];
    const level = (x: number, y: number): number =>
      x < 0 || y < 0 || x >= size || y >= size
        ? PathLevel.none
        : map.pathLevel[y * size + x]!;
    const colour = new THREE.Color();
    const put = (x: number, z: number): void => {
      positions.push(x, heightAt(map, x, z) + LIFT, z);
      colours.push(colour.r, colour.g, colour.b);
    };
    const shade = (paving: number, x: number, y: number): void => {
      colour.set(PATH_COLOURS[paving]!);
      colour.multiplyScalar(0.95 + hash2(x, y) * 0.1);
    };
    /** A flat quad given as four corners in order, facing up. */
    const quad = (c: [number, number][]): void => {
      for (const i of [0, 1, 2, 0, 2, 3]) put(...c[i]!);
    };
    const ribbon = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      width: number,
    ): void => {
      const length = Math.hypot(bx - ax, bz - az);
      const nx = (-(bz - az) / length) * (width / 2);
      const nz = ((bx - ax) / length) * (width / 2);
      for (let i = 0; i < PIECES; i++) {
        const x0 = ax + ((bx - ax) * i) / PIECES;
        const z0 = az + ((bz - az) * i) / PIECES;
        const x1 = ax + ((bx - ax) * (i + 1)) / PIECES;
        const z1 = az + ((bz - az) * (i + 1)) / PIECES;
        quad([
          [x0 + nx, z0 + nz],
          [x1 + nx, z1 + nz],
          [x1 - nx, z1 - nz],
          [x0 - nx, z0 - nz],
        ]);
      }
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const here = level(x, y);
        if (here === PathLevel.none) continue;
        const cx = x + 0.5;
        const cz = y + 0.5;
        // The knot in the middle, an octagon so that bends are rounded.
        shade(here, x, y);
        const r = WIDTH[here]! / 2;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const b = ((k + 1) / 8) * Math.PI * 2;
          put(cx, cz);
          put(cx + Math.cos(b) * r, cz + Math.sin(b) * r);
          put(cx + Math.cos(a) * r, cz + Math.sin(a) * r);
        }
        for (const [dx, dy] of AHEAD) {
          const there = level(x + dx, y + dy);
          if (there === PathLevel.none) continue;
          if (dx !== 0 && dy !== 0 && (level(x + dx, y) || level(x, y + dy))) {
            continue;
          }
          // Where the two differ, each half keeps its own.
          const mx = cx + dx / 2;
          const mz = cz + dy / 2;
          shade(here, x, y);
          ribbon(cx, cz, mx, mz, WIDTH[here]!);
          shade(there, x + dx, y + dy);
          ribbon(mx, mz, cx + dx, cz + dy, WIDTH[there]!);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    geometry.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(colours, 3),
    );
    geometry.computeVertexNormals();
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.mesh.visible = positions.length > 0;
  }
}
