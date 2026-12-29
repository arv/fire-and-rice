/**
 * A fixed number of particles in one instanced geometry, four vec4 each. A
 * particle is written once, as it is born, into the oldest slot; its shader
 * works out where it is from the game's clock and parks it once it is over.
 * So a particle costs the processor nothing after its birth, and however many
 * are asked for, there are never more than the ring holds: the oldest go.
 */
import * as THREE from 'three';

type Vec4 = readonly [number, number, number, number];

export class SlotRing {
  readonly #geometry: THREE.InstancedBufferGeometry;
  readonly #capacity: number;
  readonly #attributes: readonly THREE.InstancedBufferAttribute[];
  /** The next slot to write, and how many have ever been. */
  #next = 0;
  #used = 0;
  /** When the last of them is over, in seconds. */
  #until = -Infinity;

  /** `names` are the shader's four attributes, in the order `add` takes
   * them. */
  constructor(
    geometry: THREE.InstancedBufferGeometry,
    capacity: number,
    names: readonly [string, string, string, string],
  ) {
    this.#geometry = geometry;
    this.#capacity = capacity;
    this.#attributes = names.map(name => {
      const attribute = new THREE.InstancedBufferAttribute(
        new Float32Array(capacity * 4),
        4,
      );
      attribute.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    });
    geometry.instanceCount = 0;
  }

  /** One particle, over at `until` seconds. */
  add(until: number, ...values: readonly [Vec4, Vec4, Vec4, Vec4]): void {
    const slot = this.#next;
    this.#next = (slot + 1) % this.#capacity;
    this.#used = Math.max(this.#used, slot + 1);
    this.#until = Math.max(this.#until, until);
    for (const [i, attribute] of this.#attributes.entries()) {
      attribute.setXYZW(slot, ...values[i]!);
      attribute.addUpdateRange(slot * 4, 4);
      attribute.needsUpdate = true;
    }
  }

  /** Draw what there is at `seconds`: nothing once the last is over. */
  time(seconds: number): void {
    this.#geometry.instanceCount = seconds < this.#until ? this.#used : 0;
  }
}
