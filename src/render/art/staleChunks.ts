/**
 * Which chunks (chunked.ts) of what grows on the land must be filled again.
 * What stands on a tile depends on the tiles round it, so a change to one
 * takes in every chunk within `reach` of it.
 */
import type {BuildingSnap} from '../../protocol/messages.ts';
import {inBounds, tileIdx} from '../../shared/grid.ts';
import {forEachKeptTile} from '../../sim/footprint.ts';
import type {Chunked} from './chunked.ts';

export class StaleChunks {
  #chunked: Chunked;
  #size: number;
  #reach: number;
  #kept: ReadonlySet<number>;
  #stale = new Set<number>();

  /** All of them, to begin with. */
  constructor(
    chunked: Chunked,
    size: number,
    reach: number,
    buildings: ReadonlyMap<number, BuildingSnap>,
  ) {
    this.#chunked = chunked;
    this.#size = size;
    this.#reach = reach;
    this.#kept = keptTiles(size, buildings);
    this.addAll();
  }

  /** The tiles nothing grows on for the buildings' sake: in front of their
   * doors, and along the sides of the turned ones. */
  get kept(): ReadonlySet<number> {
    return this.#kept;
  }

  /** The buildings as they are now: round every tile they have come to keep
   * clear, or no longer do. */
  setBuildings(buildings: ReadonlyMap<number, BuildingSnap>): void {
    const was = this.#kept;
    this.#kept = keptTiles(this.#size, buildings);
    for (const i of this.#kept) if (!was.has(i)) this.addRound(i);
    for (const i of was) if (!this.#kept.has(i)) this.addRound(i);
  }

  addAll(): void {
    for (let i = 0; i < this.#chunked.across ** 2; i++) this.#stale.add(i);
  }

  /** The chunk this tile is in, and no other. */
  add(tile: number): void {
    this.#stale.add(this.#chunked.chunkOf(tile));
  }

  addRound(tile: number): void {
    const size = this.#size;
    const reach = this.#reach;
    const x = tile % size;
    const y = (tile / size) | 0;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        if (!inBounds(x + dx, y + dy, size)) continue;
        this.add(tileIdx(x + dx, y + dy, size));
      }
    }
  }

  /** Fill each of them again. */
  refill(fill: (chunk: number) => void): void {
    for (const chunk of this.#stale) fill(chunk);
    this.#stale.clear();
  }
}

function keptTiles(
  size: number,
  buildings: ReadonlyMap<number, BuildingSnap>,
): Set<number> {
  const out = new Set<number>();
  for (const b of buildings.values()) {
    forEachKeptTile(b, (x, y) => {
      if (inBounds(x, y, size)) out.add(tileIdx(x, y, size));
    });
  }
  return out;
}
