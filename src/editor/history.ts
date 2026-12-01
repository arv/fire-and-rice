import {recomputeTileBlocked, type StartSpot} from '../sim/map.ts';
import type {EditorMapState} from './editorMap.ts';

/** What one editing action can change: the authored ground and the seats. */
interface Snapshot {
  terrain: Uint8Array;
  sea: Uint8Array;
  node: Uint8Array;
  nodeAmt: Uint8Array;
  height: Float32Array;
  players: number;
  starts: StartSpot[];
}

/** Undo depth. Full-map snapshots are ~250 KB at the largest grid, so a
 * few dozen strokes of history costs single-digit megabytes of RAM. */
const CAPACITY = 30;

function capture(state: EditorMapState): Snapshot {
  return {
    terrain: Uint8Array.from(state.map.terrain),
    sea: Uint8Array.from(state.map.sea),
    node: Uint8Array.from(state.map.node),
    nodeAmt: Uint8Array.from(state.map.nodeAmt),
    height: Float32Array.from(state.map.height),
    players: state.players,
    starts: state.starts.map(s => ({...s})),
  };
}

/**
 * Write a snapshot back INTO the live state — into the existing typed
 * arrays, never fresh ones: the terrain mesh, the height field, and the
 * water shader's bed texture all hold references to these exact buffers.
 * Returns the tile indices whose ground changed (for the render resync)
 * and whether the starts moved.
 */
function apply(
  state: EditorMapState,
  snap: Snapshot,
): {tiles: number[]; starts: boolean} {
  const {map} = state;
  const tiles: number[] = [];
  for (let i = 0; i < map.terrain.length; i++) {
    if (
      map.terrain[i] !== snap.terrain[i] ||
      map.sea[i] !== snap.sea[i] ||
      map.node[i] !== snap.node[i] ||
      map.nodeAmt[i] !== snap.nodeAmt[i] ||
      map.height[i] !== snap.height[i]
    ) {
      tiles.push(i);
      map.terrain[i] = snap.terrain[i]!;
      map.sea[i] = snap.sea[i]!;
      map.node[i] = snap.node[i]!;
      map.nodeAmt[i] = snap.nodeAmt[i]!;
      map.height[i] = snap.height[i]!;
      recomputeTileBlocked(map, i);
    }
  }
  state.players = snap.players;
  const startsChanged =
    snap.starts.length !== state.starts.length ||
    snap.starts.some(
      (s, p) => s.x !== state.starts[p]!.x || s.y !== state.starts[p]!.y,
    );
  state.starts = snap.starts.map(s => ({...s}));
  return {tiles, starts: startsChanged};
}

/**
 * Stroke-grained undo/redo over one map: record() at the start of every
 * action (a paint stroke, a start drag), then undo/redo swap the live
 * state against the stacks. History is per-map — New and Import begin a
 * fresh timeline (a cross-size restore would have to rebuild the whole
 * scene anyway, which is exactly what those actions already do).
 */
export class EditorHistory {
  #undo: Snapshot[] = [];
  #redo: Snapshot[] = [];
  /** What the last record() pushed out, for forget() to put back. */
  #pushedOut: {oldest: Snapshot | undefined; redo: Snapshot[]} | null = null;

  /** Call BEFORE an action mutates the state. */
  record(state: EditorMapState): void {
    this.#undo.push(capture(state));
    const oldest =
      this.#undo.length > CAPACITY ? this.#undo.shift() : undefined;
    this.#pushedOut = {oldest, redo: this.#redo};
    this.#redo = [];
  }

  /** Take back the last record(): its action turned out to change nothing.
   * Both timelines are as they were before it. */
  forget(): void {
    if (!this.#pushedOut) return;
    const {oldest, redo} = this.#pushedOut;
    this.#pushedOut = null;
    this.#undo.pop();
    if (oldest) this.#undo.unshift(oldest);
    this.#redo = redo;
  }

  canUndo(): boolean {
    return this.#undo.length > 0;
  }

  canRedo(): boolean {
    return this.#redo.length > 0;
  }

  /** Step back; returns what changed, or null with nothing to undo. */
  undo(state: EditorMapState): {tiles: number[]; starts: boolean} | null {
    const snap = this.#undo.pop();
    if (!snap) return null;
    this.#redo.push(capture(state));
    return apply(state, snap);
  }

  /** Step forward again; returns what changed, or null with nothing to redo. */
  redo(state: EditorMapState): {tiles: number[]; starts: boolean} | null {
    const snap = this.#redo.pop();
    if (!snap) return null;
    this.#undo.push(capture(state));
    return apply(state, snap);
  }

  clear(): void {
    this.#undo = [];
    this.#redo = [];
  }
}
