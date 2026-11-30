/**
 * What a seat can see: the gameplay half of fog of war. The server asks it
 * what to send; the renderer owns only how a frontier looks.
 */
import {tileCount, tileIdx} from '../shared/grid.ts';
import {buildingDef} from './defs/buildings.ts';
import {unitDef} from './defs/units.ts';
import {footprintCentre, footprintOf} from './footprint.ts';
import type {BuildingTypeId, Owner} from './ids/types.ts';
import {isDead, type World} from './world.ts';

/** A building watches from its edges, not its middle, so its footprint
 * widens what it covers. */
export function buildingSight(type: BuildingTypeId): number {
  const def = buildingDef(type);
  return def.sight + def.size / 2;
}

/**
 * One seat's view of the map. Two grids: what is lit right now, and what
 * has ever been lit. Units are hidden by the first (a raider you saw a
 * minute ago is long gone); buildings are remembered through the second
 * (a camp does not walk away).
 */
export class SeatVision {
  /** Grid side length of the map this vision watches. */
  readonly size: number;
  /** 1 = observed this recompute. */
  readonly visible: Uint8Array;
  /** 1 = observed at some point. Never goes back to 0. */
  readonly explored: Uint8Array;
  /** Tiles that were dark last recompute and are lit now. The server owes
   * the client the current contents of these — a delta only fires when a
   * tile *changes*, so ground that was built on while unobserved would
   * otherwise stay wrong in the client's memory forever. */
  readonly revealed: number[] = [];
  #prev: Uint8Array;

  constructor(size: number) {
    this.size = size;
    const tiles = tileCount(size);
    this.visible = new Uint8Array(tiles);
    this.explored = new Uint8Array(tiles);
    this.#prev = new Uint8Array(tiles);
  }

  recompute(world: World, owner: Owner): void {
    this.visible.fill(0);
    for (const u of world.units.values()) {
      if (isDead(u) || u.owner !== owner) continue;
      this.#stamp(u.x, u.y, unitDef(u.kind).sight);
    }
    for (const b of world.buildings.values()) {
      if (b.dead || b.owner !== owner) continue;
      const c = footprintCentre(footprintOf(b));
      this.#stamp(c.x, c.y, buildingSight(b.type));
    }
    this.revealed.length = 0;
    const tiles = tileCount(this.size);
    for (let i = 0; i < tiles; i++) {
      const lit = this.visible[i]!;
      if (lit && !this.#prev[i]) this.revealed.push(i);
      if (lit) this.explored[i] = 1;
      this.#prev[i] = lit;
    }
  }

  canSee(x: number, y: number): boolean {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) return false;
    return this.visible[tileIdx(tx, ty, this.size)] === 1;
  }

  hasExplored(x: number, y: number): boolean {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size) return false;
    return this.explored[tileIdx(tx, ty, this.size)] === 1;
  }

  /** Light every tile whose center is within `radius` of (cx, cy). */
  #stamp(cx: number, cy: number, radius: number): void {
    const size = this.size;
    const r = Math.ceil(radius);
    const x0 = Math.max(0, Math.floor(cx) - r);
    const x1 = Math.min(size - 1, Math.floor(cx) + r);
    const y0 = Math.max(0, Math.floor(cy) - r);
    const y1 = Math.min(size - 1, Math.floor(cy) + r);
    const rr = radius * radius; // squared: no sqrt in the inner loop
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      const row = y * size;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        if (dx * dx + dy * dy <= rr) this.visible[row + x] = 1;
      }
    }
  }
}
