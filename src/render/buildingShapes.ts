/** Placeholder buildings: a box with a roof in the owner's colour, the goods
 * waiting at its door, and a mark over one that is not working. */
import * as THREE from 'three';
import type {BuildingSnap} from '../protocol/messages.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {goodEntries} from '../sim/defs/goods.ts';
import {doorTile, footprintOf} from '../sim/footprint.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import type {EntityId} from '../sim/ids/types.ts';
import {goodColour, IDLE_MARK, SEAT_COLOURS, WALL} from './palette.ts';

/** Wall height by footprint side. */
const HEIGHT = [0, 0.7, 1, 1.5];
/** Stacked goods drawn at a door, at most. */
const MAX_STACK = 16;

const box = new THREE.BoxGeometry(1, 1, 1);
const crate = new THREE.BoxGeometry(0.22, 0.22, 0.22);
const mark = new THREE.OctahedronGeometry(0.22);
const materials = new Map<string, THREE.Material>();

function material(colour: number, ghostly = false): THREE.Material {
  const key = `${colour}:${ghostly}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({
      color: colour,
      transparent: ghostly,
      opacity: ghostly ? 0.4 : 1,
    });
    materials.set(key, m);
  }
  return m;
}

function block(
  colour: number,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  ghostly = false,
): THREE.Mesh {
  const mesh = new THREE.Mesh(box, material(colour, ghostly));
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}

function shape(b: BuildingSnap): THREE.Group {
  const group = new THREE.Group();
  const side = buildingDef(b.type).size;
  const cx = b.x + side / 2;
  const cz = b.y + side / 2;
  const height = HEIGHT[side]!;
  const site = b.state === BuildingState.site;
  const owner = SEAT_COLOURS[b.owner] ?? WALL;
  if (site) {
    group.add(
      block(WALL, side * 0.9, height * 0.5, side * 0.9, cx, 0, cz, true),
    );
    group.add(block(owner, side * 0.9, 0.06, side * 0.9, cx, 0, cz));
  } else {
    group.add(block(WALL, side * 0.84, height, side * 0.84, cx, 0, cz));
    group.add(block(owner, side * 0.94, 0.22, side * 0.94, cx, height, cz));
  }
  const door = doorTile(footprintOf(b), b.facing);
  let n = 0;
  for (const [good, count] of goodEntries(b.outputs)) {
    for (let i = 0; i < count && n < MAX_STACK; i++, n++) {
      const stacked = new THREE.Mesh(crate, material(goodColour(good)));
      stacked.position.set(
        door.x + 0.2 + (n % 4) * 0.2,
        0.12 + Math.floor(n / 8) * 0.23,
        door.y + 0.25 + (Math.floor(n / 4) % 2) * 0.25,
      );
      group.add(stacked);
    }
  }
  if (!site && b.status !== Status.ok) {
    const idle = new THREE.Mesh(mark, material(IDLE_MARK));
    idle.position.set(cx, height + 0.8, cz);
    group.add(idle);
  }
  return group;
}

export class BuildingShapes {
  readonly group = new THREE.Group();
  #shown = new Map<EntityId, {key: string; shape: THREE.Group}>();

  update(buildings: ReadonlyMap<EntityId, BuildingSnap>): void {
    for (const [id, entry] of this.#shown) {
      if (buildings.has(id)) continue;
      this.group.remove(entry.shape);
      this.#shown.delete(id);
    }
    for (const [id, b] of buildings) {
      // Only what the shape is drawn from; rebuilt when any of it changes.
      const key = JSON.stringify([
        b.type,
        b.owner,
        b.state,
        b.status,
        b.outputs,
      ]);
      const entry = this.#shown.get(id);
      if (entry?.key === key) continue;
      if (entry) this.group.remove(entry.shape);
      const next = shape(b);
      this.group.add(next);
      this.#shown.set(id, {key, shape: next});
    }
  }
}
