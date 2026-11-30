/**
 * Every good on screen, whether on a back or in a pile: one instanced mesh a
 * good, refilled each frame.
 */
import * as THREE from 'three';
import {GOOD_IDS} from '../sim/defs/goods.ts';
import type {GoodId} from '../sim/ids/types.ts';
import {fogged, type Fog} from './fog.ts';
import {goodGeometry, goodHeights} from './goodShapes.ts';
import {Instances} from './instances.ts';

export class GoodsLayer {
  readonly group = new THREE.Group();
  /** Height of each good's shape, by id. */
  readonly heights = goodHeights();
  #goods: Instances[] = [];

  constructor(fog: Fog) {
    const material = fogged(
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        // A little of their own light, so goods stay bright in shadow.
        emissive: 0xffffff,
        emissiveIntensity: 0.06,
      }),
      fog,
    );
    for (const id of GOOD_IDS) {
      const instances = new Instances(goodGeometry(id), material);
      this.#goods[id] = instances;
      this.group.add(instances.object);
    }
  }

  begin(): void {
    for (const id of GOOD_IDS) this.#goods[id]!.begin();
  }

  add(good: GoodId, matrix: THREE.Matrix4): void {
    this.#goods[good]?.add(matrix);
  }

  end(): void {
    for (const id of GOOD_IDS) this.#goods[id]!.end();
  }
}
