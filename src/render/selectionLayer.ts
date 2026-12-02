/**
 * The ground paint for a selected building and for the one under the
 * pointer: the footprint picked out in the same band of light the units'
 * rings and the reach use (selectionLook.ts), laid on the ground's own
 * triangles so that it follows a hillside instead of cutting through it.
 * The selected one beats and carries a pool of light; a hovered one is a
 * quiet, still hint of the same thing.
 */
import * as THREE from 'three';
import type {MapView} from '../sim/map.ts';
import {SELECTION} from './palette.ts';
import {patch, type Style} from './reachLayer.ts';
import type {ReachArea} from './viewApi.ts';

/** How far past the footprint the band runs. */
const PAD = 0.15;
const CORNER = 0.35;

const SELECTED: Style = {
  colour: SELECTION,
  line: 0.12,
  wash: 0.1,
  glow: 0.6,
  halo: 0.32,
  swell: 0.045,
  travel: 0.3,
};
/** A hint, not a mark: a thin, faint band with no pool of light and no
 * beat, so that next to the selected one it is plainly the lesser. */
const HOVERED: Style = {
  colour: SELECTION,
  line: 0.05,
  wash: 0,
  glow: 0.01,
  halo: 0.1,
  swell: 0,
  travel: 0,
  strength: 0.5,
};

/** A footprint to pick out: a tile corner, a side, and the turn of a
 * building that stands off the quarters. */
export interface Mark {
  x: number;
  y: number;
  side: number;
  turn?: number;
}

export class SelectionLayer {
  readonly group = new THREE.Group();
  #map: MapView;
  #keys = ['', ''];
  #meshes: (THREE.Mesh | null)[] = [null, null];

  constructor(map: MapView) {
    this.#map = map;
  }

  /** Pick out a footprint; null clears. */
  selected(f: Mark | null): void {
    this.#set(0, f, SELECTED);
  }

  hovered(f: Mark | null): void {
    this.#set(1, f, HOVERED);
  }

  /** The ground changed: lay it again on the next call. */
  relay(): void {
    this.#keys = ['', ''];
  }

  dispose(): void {
    this.#set(0, null, SELECTED);
    this.#set(1, null, HOVERED);
  }

  #set(slot: 0 | 1, f: Mark | null, style: Style): void {
    const key = f ? `${f.x},${f.y},${f.side},${f.turn ?? 0}` : '';
    if (key === this.#keys[slot]) return;
    this.#keys[slot] = key;
    const old = this.#meshes[slot];
    if (old) {
      this.group.remove(old);
      old.geometry.dispose();
      (old.material as THREE.Material).dispose();
      this.#meshes[slot] = null;
    }
    if (!f) return;
    const area: ReachArea = {
      x0: f.x - PAD,
      y0: f.y - PAD,
      x1: f.x + f.side + PAD,
      y1: f.y + f.side + PAD,
      corner: CORNER,
      turn: f.turn ?? 0,
    };
    const mesh = patch(this.#map, area, style);
    mesh.renderOrder = 3 - slot;
    this.group.add(mesh);
    this.#meshes[slot] = mesh;
  }
}
