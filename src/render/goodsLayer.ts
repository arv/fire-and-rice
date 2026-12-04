/**
 * Every good on screen, whether on a back or in a pile: one instanced mesh a
 * good, refilled each frame.
 */
import * as THREE from 'three';
import {GOOD_IDS} from '../sim/defs/goods.ts';
import type {GoodId} from '../sim/ids/types.ts';
import type {ArtGood, ArtShape} from './art/goodsKit.ts';
import type {GoodsArt} from './art/loadArt.ts';
import {Instances} from './instances.ts';
import type {PileSpec} from './piles.ts';

export class GoodsLayer {
  readonly group = new THREE.Group();
  #goods: Instances[] = [];
  /** What shows in a carrying pole's tubs, for the goods carried so. */
  #tubs: Instances[] = [];
  #art: GoodsArt;

  /** What is made here goes with `dispose`; the geometry is the kit's, which
   * every view shares. */
  constructor(art: GoodsArt) {
    this.#art = art;
    const make = (of: ArtShape): Instances => {
      const made = new Instances(of.geometry, art.material, {
        depth: art.depth,
      });
      this.group.add(made.object);
      return made;
    };
    for (const id of GOOD_IDS) {
      const good = art.kit.good(id);
      this.#goods[id] = make(good);
      if (good.tub) this.#tubs[id] = make(good.tub);
    }
  }

  art(good: GoodId): ArtGood {
    return this.#art.kit.good(good);
  }

  /** The room a good takes in a pile. */
  pile(good: GoodId): PileSpec {
    return this.art(good).pile;
  }

  begin(): void {
    for (const instances of this.#all()) instances.begin();
  }

  add(good: GoodId, matrix: THREE.Matrix4): void {
    this.#goods[good]?.add(matrix);
  }

  /** A good as it shows in a tub: without a basket of its own, where it has
   * such a shape. */
  addInTub(good: GoodId, matrix: THREE.Matrix4): void {
    (this.#tubs[good] ?? this.#goods[good])?.add(matrix);
  }

  end(): void {
    for (const instances of this.#all()) instances.end();
  }

  /** Nothing but the instances is this view's own. */
  dispose(): void {
    for (const instances of this.#all()) {
      this.group.remove(instances.object);
      instances.release();
    }
    this.#goods = [];
    this.#tubs = [];
    this.#art.material.dispose();
    this.#art.depth.dispose();
  }

  #all(): Instances[] {
    return [...this.#goods, ...this.#tubs].filter(i => i !== undefined);
  }
}
