/**
 * An instanced mesh refilled from scratch: `begin`, `add` for each thing to
 * draw, `end`. Only the live part is sent to the GPU, and one with nothing in
 * it costs no draw call. It grows when it is full.
 */
import * as THREE from 'three';

export class Instances {
  readonly object = new THREE.Group();
  #mesh: THREE.InstancedMesh;
  #count = 0;
  #shadows: boolean;
  #colours: boolean;
  #depth: THREE.Material | undefined;
  #receives: boolean;
  #castOnly: boolean;

  constructor(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    {
      capacity = 64,
      shadows = true,
      colours = false,
      depth = undefined as THREE.Material | undefined,
      /** Whether shadows fall on it; as `shadows` when not said. */
      receives = undefined as boolean | undefined,
      /** Drawn into the shadow map and nowhere else. */
      castOnly = false,
    } = {},
  ) {
    this.#shadows = shadows;
    this.#colours = colours;
    this.#depth = depth;
    this.#receives = receives ?? shadows;
    this.#castOnly = castOnly;
    this.#mesh = this.#make(geometry, material, capacity);
    this.object.add(this.#mesh);
  }

  get count(): number {
    return this.#count;
  }

  get geometry(): THREE.BufferGeometry {
    return this.#mesh.geometry;
  }

  begin(): void {
    this.#count = 0;
  }

  add(matrix: THREE.Matrix4, colour?: THREE.Color): void {
    if (this.#count >= this.#mesh.instanceMatrix.count) this.#grow();
    matrix.toArray(this.#mesh.instanceMatrix.array, this.#count * 16);
    if (colour) this.#mesh.setColorAt(this.#count, colour);
    this.#count++;
  }

  end(): void {
    const mesh = this.#mesh;
    const n = this.#count;
    mesh.count = n;
    mesh.visible = n > 0;
    if (n === 0) return;
    for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
      if (!a) continue;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Let go of the instances alone: the geometry and material are someone
   * else's. */
  release(): void {
    this.#mesh.dispose();
  }

  dispose(): void {
    this.#mesh.geometry.dispose();
    (this.#mesh.material as THREE.Material).dispose();
    this.#mesh.dispose();
  }

  #make(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    if (this.#colours) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // Instances are all over the map; the mesh's own bounds say nothing.
    mesh.frustumCulled = false;
    mesh.castShadow = this.#shadows;
    mesh.receiveShadow = this.#receives;
    if (this.#castOnly) {
      // three asks the same of both passes before drawing a mesh, but reads
      // an instanced mesh's count only as it draws: none of them for the
      // picture, all of them for the shadow, which has hooks of its own.
      let count = 0;
      mesh.onBeforeRender = () => {
        count = mesh.count;
        mesh.count = 0;
      };
      mesh.onAfterRender = () => {
        mesh.count = count;
      };
    }
    if (this.#depth) mesh.customDepthMaterial = this.#depth;
    mesh.count = 0;
    mesh.visible = false;
    return mesh;
  }

  #grow(): void {
    const old = this.#mesh;
    const next = this.#make(
      old.geometry,
      old.material as THREE.Material,
      old.instanceMatrix.count * 2,
    );
    next.instanceMatrix.array.set(old.instanceMatrix.array);
    if (old.instanceColor && next.instanceColor) {
      next.instanceColor.array.set(old.instanceColor.array);
    }
    this.object.remove(old);
    old.dispose();
    this.object.add(next);
    this.#mesh = next;
  }
}
