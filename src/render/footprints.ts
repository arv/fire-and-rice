/**
 * Footprints: the prints of those who walk, fading out over half a minute.
 * The ground remembers everyone's passing, and where an army marches the
 * width and density of the trail says how big it was. Purely a view thing:
 * prints are stamped from the same interpolated positions the people are
 * drawn at.
 *
 * All prints live in one instanced mesh, one draw call. A stamp writes a
 * slot's matrix and birth time once; the fade happens on the graphics chip
 * (a birth time against a clock), so a print costs nothing after it is
 * stamped. Slots are a ring reused oldest-first, so the pool is a fixed size
 * whatever the map. Prints skip paths and roads (packed earth takes no new
 * mark), water, and building floors; ones already there when a path or a
 * building arrives are dropped. A stranger in the fog leaves none, so the
 * prints cannot be used to scout the dark.
 */
import * as THREE from 'three';
import {tileIdx, tileX, tileY} from '../shared/grid.ts';
import {hash2} from '../shared/math.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {fogged, type Fog} from './fog.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {ribbonCover, type PerPath} from './pathRibbon.ts';

/** How long a print stays on the ground, in seconds the view has run. */
export const PRINT_LIFE_S = 30;
/** A fresh print's strength: pressed into the ground, not stamped in ink. */
const PRINT_ALPHA = 0.7;
/** Tiles walked in one cycle of the walk, and so the march between
 * footfalls is half of it: about a run's (art/gait.ts), which is how most
 * walk. The prints keep their own count and do not follow the feet. */
export const WALK_CYCLE = 0.55;
export const STRIDE = WALK_CYCLE / 2;
/** Footfalls caught up in one frame at most, when a unit covers many
 * strides at once (a fast game, a hitch): past it the trail goes sparse. */
export const MAX_PRINTS_PER_STEP = 6;
/** Seconds without a frame past which positions are fiction (a hidden
 * page): every unit is then re-seeded where it stands. */
const STALE_GAP_S = 5;
/** Each foot lands this far to its side of the line of march, in tiles. */
const FOOT_OFFSET = 0.03;
/** The print quad, in tiles: a sandal about 30 cm long on a 4 m tile, with
 * a soft margin in the texture. */
const PRINT_W = 0.105;
const PRINT_L = 0.2;
/** Above the ground, under everything that stands on it. */
const LIFT = 0.012;
/** A birth date that kills a print: the fade then holds it at nothing until
 * the ring reuses the slot. */
const FAR_PAST = -1e9;
/** Print slots. Busy valleys outrun it and the oldest prints fade early,
 * the graceful way to be over budget; most traffic is on paths, which take
 * no prints. */
const CAPACITY = 32768;

const cover: PerPath = {trail: 0, road: 0};

/** Is this point on the drawn trail or road? The ground tints to dirt for
 * any cover at all, so the threshold is the painted fringe. */
function onPath(map: MapView, x: number, z: number): boolean {
  ribbonCover(map, x, z, cover);
  return cover.trail > 0.05 || cover.road > 0.02;
}

/** One print to place: on the march line at (x, y), heading `yaw`, foot
 * `side` (+1 right of the march, -1 left). */
export type StampFn = (x: number, y: number, yaw: number, side: number) => void;

interface Tracker {
  x: number;
  y: number;
  side: number;
  epoch: number;
}

/**
 * The stride bookkeeping, apart from three so it tests headless: per unit,
 * how far since the last footfall and which foot is next. Each pass:
 * `begin`, `advance` (or `shadow` for a move that leaves no mark) for every
 * walking unit, then `sweep` to forget the ones gone.
 */
export class FootprintPlanner {
  #trackers = new Map<number, Tracker>();
  #epoch = 0;

  begin(): void {
    this.#epoch++;
  }

  /** March a unit to (x, y), stamping a print per stride crossed. */
  advance(id: number, x: number, y: number, stamp: StampFn): void {
    const t = this.#trackers.get(id);
    if (!t) {
      // First sighting is a position, not a footfall: no print at spawn.
      this.#trackers.set(id, {
        x,
        y,
        side: (id & 1) === 0 ? 1 : -1,
        epoch: this.#epoch,
      });
      return;
    }
    t.epoch = this.#epoch;
    const dx = x - t.x;
    const dy = y - t.y;
    const dist = Math.hypot(dx, dy);
    if (dist < STRIDE) return;
    const yaw = Math.atan2(dx, dy);
    const sx = (dx / dist) * STRIDE;
    const sy = (dy / dist) * STRIDE;
    let steps = Math.floor(dist / STRIDE);
    if (steps > MAX_PRINTS_PER_STEP) {
      // A long hop: drop the middle rather than carpet it.
      steps = MAX_PRINTS_PER_STEP;
      t.x = x - sx * steps;
      t.y = y - sy * steps;
    }
    for (let k = 0; k < steps; k++) {
      t.x += sx;
      t.y += sy;
      t.side = -t.side;
      stamp(t.x, t.y, yaw, t.side);
    }
  }

  /** Move a unit without marking, so strides start from here. */
  shadow(id: number, x: number, y: number): void {
    const t = this.#trackers.get(id);
    if (t) {
      t.x = x;
      t.y = y;
      t.epoch = this.#epoch;
    } else {
      this.#trackers.set(id, {
        x,
        y,
        side: (id & 1) === 0 ? 1 : -1,
        epoch: this.#epoch,
      });
    }
  }

  /** Forget every unit the pass since `begin` did not feed. */
  sweep(): void {
    for (const [id, t] of this.#trackers) {
      if (t.epoch !== this.#epoch) this.#trackers.delete(id);
    }
  }
}

/** The print's picture, in a texture: a sandal's sole and heel as two soft
 * pads, dark earth colour, the toe at v = 0 which the quad maps to the
 * direction of march. Made in code so it needs no canvas. */
export function printTexture(): THREE.DataTexture {
  const w = 32;
  const h = 64;
  const data = new Uint8Array(w * h * 4);
  const pad = (
    px: number,
    py: number,
    rx: number,
    ry: number,
    peak: number,
  ) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot((x + 0.5 - px) / rx, (y + 0.5 - py) / ry);
        if (d >= 1) continue;
        const a = peak * (1 - d * d) ** 1.4;
        const at = (y * w + x) * 4;
        const old = data[at + 3]!;
        data[at + 3] = Math.min(255, Math.max(old, Math.round(a * 255)));
      }
    }
  };
  pad(16, 20, 12, 16, 1); // sole, toe toward the march
  pad(16, 47, 9.5, 11, 0.9); // heel
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = 32;
    data[i * 4 + 1] = 22;
    data[i * 4 + 2] = 12;
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const dummy = new THREE.Object3D();
const slope = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const normal = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

export class Footprints {
  readonly mesh: THREE.InstancedMesh;
  #map: MapView;
  #fog: Fog;
  #planner = new FootprintPlanner();
  #birth: THREE.InstancedBufferAttribute;
  /** Where each slot's print lies, for dropping it under a new path. */
  #printX = new Float32Array(CAPACITY);
  #printZ = new Float32Array(CAPACITY);
  #uNow = {value: 0};
  #cursor = 0;
  /** High-water mark of touched slots: what the mesh draws. */
  #high = 0;
  #lastMs = 0;
  #now = 0;
  #stale = false;
  #stamped = false;
  /** The current unit's prints obey the fog (it is someone else's). */
  #foreign = false;

  constructor(map: MapView, fog: Fog) {
    this.#map = map;
    this.#fog = fog;
    const geometry = new THREE.PlaneGeometry(PRINT_W, PRINT_L);
    geometry.rotateX(-Math.PI / 2);
    this.#birth = new THREE.InstancedBufferAttribute(
      new Float32Array(CAPACITY),
      1,
    );
    this.#birth.setUsage(THREE.DynamicDrawUsage);
    this.#birth.array.fill(FAR_PAST);
    geometry.setAttribute('aBirth', this.#birth);

    const material = new THREE.MeshLambertMaterial({
      map: printTexture(),
      transparent: true,
      // A skin on the ground: tested against the world, never written.
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    // The fade runs on the chip from the print's birth. The cache key is
    // load-bearing: the fog wraps every material's hook in the same text, and
    // three keys programs by it, so without this the material could be handed
    // a Lambert program compiled without the fade.
    material.customProgramCacheKey = () => 'footprints-fade';
    material.onBeforeCompile = shader => {
      shader.uniforms.uNow = this.#uNow;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aBirth;\nuniform float uNow;\nvarying float vFade;',
        )
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          {
            // Full strength for the first third of its life, then a
            // straight fade to nothing.
            float age = (uNow - aBirth) / ${PRINT_LIFE_S.toFixed(1)};
            vFade = ${PRINT_ALPHA.toFixed(2)} * clamp(1.5 - age * 1.5, 0.0, 1.0);
          }`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFade;')
        .replace(
          '#include <map_fragment>',
          '#include <map_fragment>\ndiffuseColor.a *= vFade;',
        );
    };
    fogged(material, fog);

    this.mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // The bounds describe the geometry at the origin, not the instances.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
  }

  /** Start a frame: advance the fade clock. */
  begin(nowMs: number): void {
    const raw = this.#lastMs > 0 ? (nowMs - this.#lastMs) / 1000 : 0;
    this.#lastMs = nowMs;
    // The clamp smooths hitches and holds prints across a hidden stretch.
    this.#now += Math.min(raw, 0.1);
    this.#uNow.value = this.#now;
    if (raw > STALE_GAP_S) this.#stale = true;
    this.#stamped = false;
    this.#planner.begin();
  }

  /** A unit walking at (x, z) this frame; `own` if it is the viewer's. */
  walk(id: number, x: number, z: number, own: boolean): void {
    if (this.#stale) {
      this.#planner.shadow(id, x, z);
      return;
    }
    this.#foreign = !own;
    this.#planner.advance(id, x, z, this.#stamp);
  }

  /** A unit that is not walking: it leaves nothing and its stride resets. */
  stand(id: number, x: number, z: number): void {
    this.#planner.shadow(id, x, z);
  }

  /** End the frame; send what was stamped. */
  end(): void {
    this.#planner.sweep();
    this.#stale = false;
    if (this.#stamped) {
      this.mesh.count = this.#high;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.#birth.needsUpdate = true;
    }
  }

  /** Drop the prints on tiles that changed (all of them when null) and now
   * hold a path, a building or water. */
  refresh(tiles: readonly number[] | null): void {
    if (this.#high === 0) return;
    const size = this.#map.size;
    let swept: Set<number> | null = null;
    if (tiles) {
      if (tiles.length === 0) return;
      swept = new Set();
      // A path's ribbon reaches a tile or so past the tiles that changed.
      for (const t of tiles) {
        const tx = tileX(t, size);
        const ty = tileY(t, size);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = tx + dx;
            const ny = ty + dy;
            if (nx >= 0 && ny >= 0 && nx < size && ny < size) {
              swept.add(tileIdx(nx, ny, size));
            }
          }
        }
      }
    }
    let culled = false;
    for (let slot = 0; slot < this.#high; slot++) {
      if (this.#uNow.value - this.#birth.getX(slot) >= PRINT_LIFE_S) continue;
      const x = this.#printX[slot]!;
      const z = this.#printZ[slot]!;
      if (swept && !swept.has(tileIdx(Math.floor(x), Math.floor(z), size)))
        continue;
      if (!this.#bare(x, z)) continue;
      this.#birth.setX(slot, FAR_PAST);
      this.#birth.addUpdateRange(slot, 1);
      culled = true;
    }
    if (culled) this.#birth.needsUpdate = true;
  }

  /** Is this ground one that takes no print? */
  #bare(x: number, z: number): boolean {
    const map = this.#map;
    const idx = tileIdx(Math.floor(x), Math.floor(z), map.size);
    return (
      map.terrain[idx] === Terrain.water ||
      map.buildingAt[idx]! >= 0 ||
      heightAt(map, x, z) < WATER_SURFACE + 0.02 ||
      onPath(map, x, z)
    );
  }

  #stamp: StampFn = (x, y, yaw, side) => {
    // Feet straddle the line of march; the checks judge where the foot lands.
    const px = x + Math.cos(yaw) * FOOT_OFFSET * side;
    const pz = y - Math.sin(yaw) * FOOT_OFFSET * side;
    const {size} = this.#map;
    if (px < 0 || pz < 0 || px >= size || pz >= size) return;
    if (this.#bare(px, pz)) return;
    // A stranger's footfall may land past where the fog test passed.
    if (this.#foreign && !this.#fog.canSee(px, pz)) return;

    const slot = this.#cursor;
    this.#cursor = (this.#cursor + 1) % CAPACITY;
    if (slot >= this.#high) this.#high = slot + 1;
    this.#printX[slot] = px;
    this.#printZ[slot] = pz;

    // Lie in the ground's plane: its slope from the heights round the foot.
    const e = 0.08;
    const h = heightAt(this.#map, px, pz);
    normal
      .set(
        heightAt(this.#map, px - e, pz) - heightAt(this.#map, px + e, pz),
        2 * e,
        heightAt(this.#map, px, pz - e) - heightAt(this.#map, px, pz + e),
      )
      .normalize();
    slope.setFromUnitVectors(UP, normal);
    // A little splay and size jitter, keyed to the slot, so a column reads
    // as many feet rather than a stencilled line.
    turn.setFromAxisAngle(AXIS_Y, yaw + (hash2(slot, 611) - 0.5) * 0.3);
    dummy.position.set(px, h + LIFT, pz);
    dummy.quaternion.copy(slope).multiply(turn);
    const s = 0.85 + hash2(slot, 613) * 0.3;
    dummy.scale.set(s, 1, s);
    dummy.updateMatrix();
    this.mesh.setMatrixAt(slot, dummy.matrix);
    this.mesh.instanceMatrix.addUpdateRange(slot * 16, 16);
    this.#birth.setX(slot, this.#now);
    this.#birth.addUpdateRange(slot, 1);
    this.#stamped = true;
  };

  dispose(): void {
    this.mesh.geometry.dispose();
    const material = this.mesh.material as THREE.MeshLambertMaterial;
    material.map?.dispose();
    material.dispose();
    this.mesh.dispose();
  }
}
