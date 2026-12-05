/**
 * Goods lying on the ground where a building was pulled down (the sim's
 * heaps): stacked as the piles at a building's door are, with the same
 * layout and the same models, on the bare ground and with nothing under
 * them. A heap is shown to whoever can see its tile, and shrinks as loads
 * are taken.
 */
import * as THREE from 'three';
import type {HeapSnap} from '../protocol/messages.ts';
import type {Owner} from '../sim/ids/types.ts';
import type {MapView} from '../sim/map.ts';
import {drawPile} from './buildings.ts';
import type {Fog} from './fog.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {heightAt} from './heights.ts';
import {layPile, OUTPUT_PILE, type PileItem, type PileSpecs} from './piles.ts';

interface Lying {
  owner: Owner;
  x: number;
  y: number;
  items: PileItem[];
}

export class Heaps {
  #map: MapView;
  #fog: Fog;
  #viewer: Owner;
  #specs: PileSpecs;
  #lying: Lying[] = [];
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();

  constructor(map: MapView, fog: Fog, viewer: Owner, specs: PileSpecs) {
    this.#map = map;
    this.#fog = fog;
    this.#viewer = viewer;
    this.#specs = specs;
  }

  /** Draw for another seat (a replay). */
  watch(viewer: Owner): void {
    this.#viewer = viewer;
  }

  /** The heaps as the sim last told them. */
  set(heaps: readonly HeapSnap[]): void {
    this.#lying = heaps.map(h => ({
      owner: h.owner,
      x: h.x,
      y: h.y,
      items: layPile(h.goods, OUTPUT_PILE, this.#specs),
    }));
  }

  frame(goods: GoodsLayer): void {
    for (const {owner, x, y, items} of this.#lying) {
      if (owner !== this.#viewer && !this.#fog.canSee(x, y)) continue;
      const cx = x + 0.5;
      const cz = y + 0.5;
      drawPile(
        {
          items,
          x: cx,
          z: cz,
          ground: heightAt(this.#map, cx, cz),
          // Laid along the map's x, away from it along z, as a pile at a
          // door facing south is.
          along: [1, 0],
          out: [0, 1],
        },
        goods,
        this.#matrix,
        this.#at,
        this.#turn,
        this.#scale,
      );
    }
  }
}
