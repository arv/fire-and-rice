/**
 * The ground paint for a selected building and for the one under the
 * pointer: the footprint picked out in the same band of light the units'
 * rings and the reach use (selectionLook.ts), laid on the ground's own
 * triangles so that it follows a hillside instead of cutting through it.
 * The selected one beats and carries a pool of light; a hovered one is a
 * quiet, still hint of the same thing. A building whose goods nobody
 * collects carries the same band in amber, a little wider, so that it reads
 * round a selected one. A building being placed has it too, green where it
 * may stand and red where not, with a chevron out of its door.
 */
import * as THREE from 'three';
import type {BuildingSnap} from '../protocol/messages.ts';
import {footprintOf, isTurned} from '../sim/footprint.ts';
import type {MapView} from '../sim/map.ts';
import {FULL_FRAME, GHOST_BAD, GHOST_OK, SELECTION} from './palette.ts';
import {angleAxes, angleTurn} from './piles.ts';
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

/** Goods waiting: amber, beating, with a soft pool, wider than the
 * selection's band so that both show on a selected one. */
const WAITING: Style = {
  colour: FULL_FRAME,
  line: 0.06,
  wash: 0.08,
  glow: 0.5,
  halo: 0.22,
  swell: 0.05,
  travel: 0.4,
};
const WAITING_PAD = 0.4;

/** Where a building would go: steady and clear, no beat to read as a
 * warning. */
const PLACING: Omit<Style, 'colour'> = {
  line: 0.06,
  wash: 0.14,
  glow: 0.5,
  halo: 0.25,
  swell: 0,
  travel: 0,
};
/** How far out of the wall the chevron's middle lies, in tiles. */
const DOOR_ARROW = 0.5;

/** A building about to be placed. */
export interface Placing {
  x: number;
  y: number;
  side: number;
  angle: number;
  ok: boolean;
}

/** A footprint to pick out: a tile corner, a side, and the turn of a
 * building that stands off the quarters. */
export interface Mark {
  x: number;
  y: number;
  side: number;
  turn?: number;
}

/** A building's footprint as a mark. */
export function markOf(b: BuildingSnap): Mark {
  const turn = isTurned(b.angle) ? angleTurn(b.angle) : 0;
  return {...footprintOf(b), turn};
}

const keyOf = (f: Mark): string => `${f.x},${f.y},${f.side},${f.turn ?? 0}`;

function area(f: Mark, pad: number): ReachArea {
  return {
    x0: f.x - pad,
    y0: f.y - pad,
    x1: f.x + f.side + pad,
    y1: f.y + f.side + pad,
    corner: CORNER + pad - PAD,
    turn: f.turn ?? 0,
  };
}

function drop(group: THREE.Group, mesh: THREE.Mesh): void {
  group.remove(mesh);
  mesh.geometry.dispose();
  (mesh.material as THREE.Material).dispose();
}

export class SelectionLayer {
  readonly group = new THREE.Group();
  #map: MapView;
  #keys = ['', ''];
  #meshes: (THREE.Mesh | null)[] = [null, null];
  #waiting = new Map<string, THREE.Mesh>();
  #placingKey = '';
  #placingAt: Placing | null = null;
  #placing: THREE.Mesh | null = null;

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

  /** Pick out the buildings whose goods are waiting to be collected. Laid
   * anew only for those that changed. */
  waiting(marks: readonly Mark[]): void {
    const want = new Map(marks.map(f => [keyOf(f), f]));
    for (const [key, mesh] of this.#waiting) {
      if (want.has(key)) continue;
      drop(this.group, mesh);
      this.#waiting.delete(key);
    }
    for (const [key, f] of want) {
      if (this.#waiting.has(key)) continue;
      const mesh = patch(this.#map, area(f, WAITING_PAD), WAITING);
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.#waiting.set(key, mesh);
    }
  }

  /** Show where a building would go, and which way its door faces; null
   * clears. */
  placing(p: Placing | null): void {
    const key = p ? `${p.x},${p.y},${p.side},${p.angle},${p.ok}` : '';
    if (key === this.#placingKey) return;
    this.#placingKey = key;
    this.#placingAt = p;
    if (this.#placing) drop(this.group, this.#placing);
    this.#placing = null;
    if (!p) return;
    const turn = isTurned(p.angle) ? angleTurn(p.angle) : 0;
    const {out} = angleAxes(p.angle);
    const reach = p.side / 2 + DOOR_ARROW;
    const mesh = patch(
      this.#map,
      area({x: p.x, y: p.y, side: p.side, turn}, PAD),
      {...PLACING, colour: p.ok ? GHOST_OK : GHOST_BAD},
      {
        x: p.x + p.side / 2 + out[0] * reach,
        y: p.y + p.side / 2 + out[1] * reach,
        dx: out[0],
        dy: out[1],
      },
    );
    mesh.renderOrder = 4;
    this.group.add(mesh);
    this.#placing = mesh;
  }

  /** The ground changed: lay it again on the next call. */
  relay(): void {
    this.#keys = ['', ''];
    this.waiting([]);
    // Laid again at once: placing is not asked again until the pointer moves.
    this.#placingKey = '';
    this.placing(this.#placingAt);
  }

  dispose(): void {
    this.#set(0, null, SELECTED);
    this.#set(1, null, HOVERED);
    this.waiting([]);
    this.placing(null);
  }

  #set(slot: 0 | 1, f: Mark | null, style: Style): void {
    const key = f ? keyOf(f) : '';
    if (key === this.#keys[slot]) return;
    this.#keys[slot] = key;
    const old = this.#meshes[slot];
    if (old) {
      drop(this.group, old);
      this.#meshes[slot] = null;
    }
    if (!f) return;
    const mesh = patch(this.#map, area(f, PAD), style);
    mesh.renderOrder = 3 - slot;
    this.group.add(mesh);
    this.#meshes[slot] = mesh;
  }
}
