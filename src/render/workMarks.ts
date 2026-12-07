/**
 * The tiles a work area being moved would cover (trees, rocks, fish, spots to
 * plant), each lit with the reach's light: the shared soft ring
 * (selectionLook.ts) added onto the picture. Drawn over what stands there, so
 * that a tree in a thick wood lights up too.
 */
import * as THREE from 'three';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {schoolAt} from './art/landscapePlan.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {Instances} from './instances.ts';
import {REACH_HELPED} from './palette.ts';
import {makeRingTexture} from './selectionLook.ts';

/** How far above the ground a mark lies, in tiles: up in a tree's crown, at
 * a rock's shoulder, and just clear of open ground and water. */
const LIFT: Partial<Record<number, number>> = {
  [Node.tree]: 0.45,
  [Node.rock]: 0.2,
  [Node.sulfurVent]: 0.12,
};
const CLEAR = 0.07;
/** A mark's width in tiles. */
const WIDE = 1.15;

/** Where the mark of a tile lies, in tiles: over its middle, or over the
 * school of a fishing ground, which keeps off the bank. */
export function markAt(
  map: Pick<MapView, 'size' | 'height' | 'terrain' | 'node'>,
  i: number,
): {x: number; y: number; z: number} {
  const {x, z} =
    map.node[i] === Node.fish
      ? schoolAt(map, i)
      : {x: (i % map.size) + 0.5, z: ((i / map.size) | 0) + 0.5};
  const ground = Math.max(heightAt(map, x, z), WATER_SURFACE);
  return {x, y: ground + (LIFT[map.node[i]!] ?? CLEAR), z};
}

export class WorkMarks {
  readonly group = new THREE.Group();
  #map: MapView;
  #marks: Instances;
  #texture = makeRingTexture();
  #shown: readonly number[] | null = null;

  constructor(map: MapView) {
    this.#map = map;
    this.#marks = new Instances(
      new THREE.PlaneGeometry(WIDE, WIDE).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: REACH_HELPED,
        map: this.#texture,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        // A signal, not a thing in the scene: neither graded nor hazed.
        toneMapped: false,
        fog: false,
      }),
      {shadows: false},
    );
    this.group.add(this.#marks.object);
  }

  set(tiles: readonly number[] | null): void {
    if (tiles === this.#shown) return;
    this.#shown = tiles;
    const map = this.#map;
    const matrix = new THREE.Matrix4();
    this.#marks.begin();
    for (const i of tiles ?? []) {
      const {x, y, z} = markAt(map, i);
      this.#marks.add(matrix.makeTranslation(x, y, z));
    }
    this.#marks.end();
  }

  dispose(): void {
    this.#marks.dispose();
    this.#texture.dispose();
  }
}
