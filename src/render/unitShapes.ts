/**
 * Placeholder units: an instanced box person, a small box for what it
 * carries, and a ring under the selected. Positions are interpolated between
 * the two newest publishes. Task 1C swaps in the crowd test's walker.
 */
import * as THREE from 'three';
import {
  auxByte,
  MAX_UNITS,
  PUBLISH_INTERVAL_MS,
  type SabReader,
} from '../protocol/sabLayout.ts';
import {unitDef} from '../sim/defs/units.ts';
import type {EntityId, UnitTypeId as Kind} from '../sim/ids/types.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {goodColour, SEAT_COLOURS, SELECTION, WALL} from './palette.ts';

function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_UNITS);
  mesh.count = 0;
  // Instances are all over the map; the mesh's own bounds say nothing.
  mesh.frustumCulled = false;
  return mesh;
}

export interface DrawnUnit {
  id: EntityId;
  x: number;
  y: number;
}

export class UnitShapes {
  readonly group = new THREE.Group();
  /** Where each living unit was drawn last frame, for picking. */
  readonly drawn: DrawnUnit[] = [];
  #bodies = instanced(
    new THREE.BoxGeometry(0.3, 0.6, 0.22).translate(0, 0.3, 0),
    new THREE.MeshLambertMaterial(),
  );
  #loads = instanced(
    new THREE.BoxGeometry(0.24, 0.2, 0.24),
    new THREE.MeshLambertMaterial(),
  );
  #rings = instanced(
    new THREE.RingGeometry(0.3, 0.4, 20).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({color: SELECTION}),
  );
  #selected = new Set<EntityId>();
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();
  #colour = new THREE.Color();
  #headings = new Map<EntityId, number>();

  constructor() {
    this.group.add(this.#bodies, this.#loads, this.#rings);
  }

  select(ids: readonly EntityId[]): void {
    this.#selected = new Set(ids);
  }

  update(units: SabReader, now: number): void {
    units.poll(now);
    const {prev, latest} = units;
    const t = Math.min(1, (now - units.latestObservedAt) / PUBLISH_INTERVAL_MS);
    this.drawn.length = 0;
    let bodies = 0;
    let loads = 0;
    let rings = 0;
    for (let i = 0; i < latest.count; i++) {
      const id = latest.ids[i]!;
      let x = latest.xs[i]!;
      let z = latest.ys[i]!;
      const before = prev.index.get(id);
      if (before !== undefined) {
        const dx = x - prev.xs[before]!;
        const dz = z - prev.ys[before]!;
        if (dx * dx + dz * dz > 1e-6) {
          this.#headings.set(id, Math.atan2(dx, dz));
        }
        x = prev.xs[before]! + dx * t;
        z = prev.ys[before]! + dz * t;
      }
      const kind = auxByte(latest, i, 'kind') as Kind;
      const dead = auxByte(latest, i, 'action') === UnitAction.dead;
      const def = unitDef(kind);
      this.#turn.setFromAxisAngle(
        THREE.Object3D.DEFAULT_UP,
        this.#headings.get(id) ?? 0,
      );
      // Mounts and horses are longer, soldiers taller; the dead lie flat.
      const long = def.mounted || kind === UnitTypeId.packHorse ? 2.4 : 1;
      const tall = dead ? 0.2 : def.mounted ? 1.4 : def.soldier ? 1.15 : 1;
      this.#scale.set(1, tall, long);
      this.#matrix.compose(this.#at.set(x, 0, z), this.#turn, this.#scale);
      this.#bodies.setMatrixAt(bodies, this.#matrix);
      this.#colour.set(SEAT_COLOURS[auxByte(latest, i, 'owner')] ?? WALL);
      // Civilians pale, soldiers full strength.
      if (!def.soldier) this.#colour.lerp(new THREE.Color(0xffffff), 0.45);
      this.#bodies.setColorAt(bodies, this.#colour);
      bodies++;
      if (dead) continue;
      this.drawn.push({id, x, y: z});
      const good = auxByte(latest, i, 'carryGood');
      if (good !== 0) {
        this.#matrix.makeTranslation(x, 0.76 * tall, z);
        this.#loads.setMatrixAt(loads, this.#matrix);
        this.#loads.setColorAt(loads, this.#colour.set(goodColour(good)));
        loads++;
      }
      if (this.#selected.has(id)) {
        this.#matrix.makeTranslation(x, 0.04, z);
        this.#rings.setMatrixAt(rings++, this.#matrix);
      }
    }
    for (const [mesh, count] of [
      [this.#bodies, bodies],
      [this.#loads, loads],
      [this.#rings, rings],
    ] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
