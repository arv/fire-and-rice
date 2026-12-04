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
import {patch, patches, type Arrow, type Style} from './reachLayer.ts';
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

/** A footprint to pick out: a tile corner, a side, the turn of a
 * building that stands off the quarters, and the way its door faces. */
export interface Mark {
  x: number;
  y: number;
  side: number;
  turn?: number;
  door?: readonly [number, number];
}

/** A footprint of a building at `angle`, as a mark. */
function markAt(f: {x: number; y: number; side: number}, angle: number): Mark {
  const turn = isTurned(angle) ? angleTurn(angle) : 0;
  return {x: f.x, y: f.y, side: f.side, turn, door: angleAxes(angle).out};
}

/** A building's footprint as a mark. */
export function markOf(b: BuildingSnap): Mark {
  return markAt(footprintOf(b), b.angle);
}

const keyOf = (f: Mark): string =>
  `${f.x},${f.y},${f.side},${f.turn ?? 0},${f.door?.join(',') ?? ''}`;

/** The chevron out of a mark's door, if it has one: what makes a selected
 * or placed building's band read as a speech bubble pointing the way in. */
function doorArrow(f: Mark): Arrow | undefined {
  if (!f.door) return undefined;
  const [dx, dy] = f.door;
  const reach = f.side / 2 + DOOR_ARROW;
  return {
    x: f.x + f.side / 2 + dx * reach,
    y: f.y + f.side / 2 + dy * reach,
    dx,
    dy,
  };
}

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
  #waitingKey = '';
  #waiting: THREE.Mesh | null = null;
  #placingKey = '';
  #placingAt: Placing | null = null;
  #placing: THREE.Mesh | null = null;

  constructor(map: MapView) {
    this.#map = map;
  }

  /** Pick out a footprint, with a chevron out of its door; null clears. */
  selected(f: Mark | null): void {
    this.#set(0, f, SELECTED, true);
  }

  /** A quiet hint: no chevron. */
  hovered(f: Mark | null): void {
    this.#set(1, f, HOVERED, false);
  }

  /** Pick out the buildings whose goods are waiting to be collected, all
   * in one mesh: laid anew only when the set changes. */
  waiting(marks: readonly Mark[]): void {
    const key = marks.map(keyOf).join(';');
    if (key === this.#waitingKey) return;
    this.#waitingKey = key;
    if (this.#waiting) drop(this.group, this.#waiting);
    this.#waiting = null;
    if (marks.length === 0) return;
    const mesh = patches(
      this.#map,
      marks.map(f => ({area: area(f, WAITING_PAD)})),
      WAITING,
    );
    mesh.renderOrder = 1;
    this.group.add(mesh);
    this.#waiting = mesh;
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
    const f = markAt(p, p.angle);
    const mesh = patch(
      this.#map,
      area(f, PAD),
      {...PLACING, colour: p.ok ? GHOST_OK : GHOST_BAD},
      doorArrow(f),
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
    this.#set(0, null, SELECTED, true);
    this.#set(1, null, HOVERED, false);
    this.waiting([]);
    this.placing(null);
  }

  #set(slot: 0 | 1, f: Mark | null, style: Style, arrow: boolean): void {
    const key = f ? keyOf(f) : '';
    if (key === this.#keys[slot]) return;
    this.#keys[slot] = key;
    const old = this.#meshes[slot];
    if (old) {
      drop(this.group, old);
      this.#meshes[slot] = null;
    }
    if (!f) return;
    const mesh = patch(
      this.#map,
      area(f, PAD),
      style,
      arrow ? doorArrow(f) : undefined,
    );
    mesh.renderOrder = 3 - slot;
    this.group.add(mesh);
    this.#meshes[slot] = mesh;
  }
}
