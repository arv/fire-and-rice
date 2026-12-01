/**
 * Every good on screen, whether on a back or in a pile: one instanced mesh a
 * good, refilled each frame. The shapes are the stand-ins until `useArt`
 * brings the art (art/goodsKit.ts), where there is any.
 */
import * as THREE from 'three';
import {GOOD_IDS} from '../sim/defs/goods.ts';
import type {GoodId} from '../sim/ids/types.ts';
import type {ArtGood, ArtShape} from './art/goodsKit.ts';
import type {GoodsArt} from './art/loadArt.ts';
import {fogged, type Fog} from './fog.ts';
import {goodGeometry, goodHeights} from './goodShapes.ts';
import {Instances} from './instances.ts';
import {STAND_IN_PILE, type PileSpec} from './piles.ts';

export class GoodsLayer {
  readonly group = new THREE.Group();
  /** Height of each stand-in shape, by id. */
  readonly heights = goodHeights();
  #goods: Instances[] = [];
  /** What shows in a carrying pole's tubs, for the goods carried so. */
  #tubs: Instances[] = [];
  #art: GoodsArt | null = null;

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

  /** Draw every good with its art from now on. What is made here goes with
   * `dispose`; the geometry is the kit's, which every view shares. */
  useArt(art: GoodsArt): void {
    for (const instances of this.#goods) {
      if (!instances) continue;
      this.group.remove(instances.object);
      instances.dispose();
    }
    this.#goods = [];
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

  /** What the art knows of a good, while the art is drawn. */
  art(good: GoodId): ArtGood | null {
    return this.#art?.kit.good(good) ?? null;
  }

  /** The room a good takes in a pile. */
  pile(good: GoodId): PileSpec {
    return (
      this.art(good)?.pile ?? {...STAND_IN_PILE, step: this.heights[good]!}
    );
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

  /** With the art, nothing but the instances is this view's own. */
  dispose(): void {
    if (!this.#art) return;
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
