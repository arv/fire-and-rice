/**
 * The bridges over the fords (fords.ts). A river's ford is land in the sim;
 * the view draws shallow water over it and a bridge across, from bank to
 * bank, with its ends on the ground. Walkers whose way runs along the
 * bridge are drawn up on its deck, those who cross beside it wade. The sim
 * hears none of it.
 *
 * Lengths are in tiles, heights too.
 */
import {BRIDGES, type BridgeDesign} from '../../tools/art/recipes/landscape.ts';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {inBounds, tileIdx} from '../shared/grid.ts';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import {findFords, type Ford, type FordMap} from './fords.ts';
import {heightAt, setFordWater} from './heights.ts';

/** What the bridges read of the map. */
export type BridgeMap = FordMap &
  Pick<MapView, 'height' | 'node' | 'buildingAt'>;

export interface Bridge {
  /** The design: a recipe of the landscape's (tools/art/recipes). */
  key: string;
  /** The middle of the deck on the ground, and the way it runs: a model
   * turned by `turn` about the up axis, whose length lies along x. */
  x: number;
  z: number;
  turn: number;
  /** The unit vector along the deck, in map x and y. */
  along: {x: number; y: number};
  /** How far from the middle to each end. */
  half: number;
  /** How much longer than the pack's piece it is drawn. */
  stretch: number;
  /** The height of the model's origin: its ends rest on the banks. */
  level: number;
  design: BridgeDesign;
}

/** The planks are walked on this far to either side of the middle: inside
 * the rails. Past it, up to the taper, they are stepped off. */
export const DECK_HALF = 0.42;
const TAPER = 0.18;
/** A bridge is no longer or shorter than this next to the pack's piece. */
const MOST_STRETCH = 1.25;
const LEAST_STRETCH = 0.8;
/** The room the ends take on the banks, beyond the water's edge. */
const BANK = 0.45;
/** How far along the river a bridge may be moved to clear what stands
 * there, in steps. */
const SHIFTS = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2];
/** The ends sink this far into the ground, so that no gap shows. */
const SINK = 0.02;

/** The design that fits a span between banks, and how long it is drawn. */
function fitting(span: number): {design: BridgeDesign; stretch: number} | null {
  let best: {design: BridgeDesign; stretch: number} | null = null;
  for (const design of BRIDGES) {
    const natural = design.length / METRES_PER_TILE;
    const stretch = span / natural;
    if (stretch < LEAST_STRETCH || stretch > MOST_STRETCH) continue;
    if (
      !best ||
      Math.abs(Math.log(stretch)) < Math.abs(Math.log(best.stretch))
    ) {
      best = {design, stretch};
    }
  }
  return best;
}

/** The height of a bridge's planks at `at` tiles from its middle along it,
 * from the model's origin: an arch, flat-topped by none, that is the pack's
 * rise over its feet at the middle. */
export function archAt(b: Bridge, at: number): number {
  const u = at / b.half;
  const {rise, foot} = b.design;
  return (foot + rise * (1 - u * u)) / METRES_PER_TILE;
}

/** Where a place lies on a bridge: along it and across it, from its middle. */
export function onBridge(
  b: Bridge,
  x: number,
  z: number,
): {along: number; across: number} {
  const dx = x - b.x;
  const dz = z - b.z;
  return {
    along: dx * b.along.x + dz * b.along.y,
    across: dx * -b.along.y + dz * b.along.x,
  };
}

/**
 * How high a walker at (x, z) is drawn: the ground's height, or the planks'
 * where they are above it and it is on the bridge. Whoever steps on the
 * deck's side is lifted by degrees, and the arch meets the ground at its
 * ends, so nobody is ever put up or down in a step.
 */
export function floorOn(
  bridges: readonly Bridge[],
  x: number,
  z: number,
  ground: number,
): number {
  let floor = ground;
  for (const b of bridges) {
    const {along, across} = onBridge(b, x, z);
    if (Math.abs(along) >= b.half) continue;
    const off = Math.abs(across);
    if (off >= DECK_HALF + TAPER) continue;
    const deck = b.level + archAt(b, along);
    if (deck <= ground) continue;
    const held = off <= DECK_HALF ? 1 : 1 - (off - DECK_HALF) / TAPER;
    // Smoothed, so that the step to the side has no corner.
    const lift = held * held * (3 - 2 * held);
    floor = Math.max(floor, ground + (deck - ground) * lift);
  }
  return floor;
}

/** Whether the middle of a tile lies clear of a bridge's deck. */
function clear(b: Bridge, x: number, z: number): boolean {
  const {along, across} = onBridge(b, x, z);
  return !(
    Math.abs(along) <= b.half + 0.4 && Math.abs(across) <= DECK_HALF + 0.55
  );
}

/** The bridge over a ford: where it crosses, as near the middle as nothing
 * stands in its way; or null for none, or no design to fit. */
export function bridgeOver(map: BridgeMap, ford: Ford): Bridge | null {
  const fit = fitting(ford.length + 2 * BANK);
  if (!fit) return null;
  const {design, stretch} = fit;
  const half = (design.length / METRES_PER_TILE / 2) * stretch;
  const turn = Math.atan2(-ford.across.y, ford.across.x);
  for (const shift of SHIFTS) {
    if (Math.abs(shift) > ford.width / 2 - DECK_HALF) continue;
    const x = ford.x + ford.along.x * shift;
    const z = ford.y + ford.along.y * shift;
    const at: Bridge = {
      key: design.key,
      x,
      z,
      turn,
      along: ford.across,
      half,
      stretch,
      level: 0,
      design,
    };
    // Nothing built or growing where the deck lies.
    let free = true;
    const reach = Math.ceil(half + DECK_HALF + 1);
    for (let ty = Math.floor(z - reach); ty <= Math.ceil(z + reach); ty++) {
      for (let tx = Math.floor(x - reach); tx <= Math.ceil(x + reach); tx++) {
        if (!inBounds(tx, ty, map.size) || clear(at, tx + 0.5, ty + 0.5)) {
          continue;
        }
        const i = tileIdx(tx, ty, map.size);
        if (map.buildingAt[i] !== -1 || map.node[i] !== Node.none) free = false;
      }
    }
    if (!free) continue;
    // The ends on the banks: the lower of the two sets the height.
    const feet = [-1, 1].map(side =>
      heightAt(
        map,
        x + ford.across.x * half * side * 0.98,
        z + ford.across.y * half * side * 0.98,
      ),
    );
    at.level = Math.max(feet[0]!, feet[1]!) - SINK;
    return at;
  }
  return null;
}

/**
 * The fords of a map as the view draws them: the river over each, and a
 * bridge across it. Where no bridge fits, the ford stays land. A ford is given up (as the sim's land again)
 * where something is built on it, and found again when that is gone.
 */
export class Fords {
  readonly #map: BridgeMap;
  #fords: Ford[];
  /** What the map's terrain was when the fords were found. */
  readonly #terrain: Uint8Array;
  /** The tiles whose building spoils a ford: a mask, over all the fords'. */
  readonly #near: Uint8Array;
  readonly #mask: Uint8Array;
  #bridges: Bridge[] = [];
  /** Counts the changes to `bridges`. */
  version = 0;

  constructor(map: BridgeMap) {
    this.#map = map;
    this.#terrain = map.terrain.slice();
    this.#fords = findFords(map);
    this.#mask = new Uint8Array(map.size * map.size);
    this.#near = new Uint8Array(map.size * map.size);
    this.#lay();
  }

  /** The bridges drawn now. */
  get bridges(): readonly Bridge[] {
    return this.#bridges;
  }

  /**
   * After a change to the map at these tiles (all of them when null): the
   * tiles to draw again, or null for all.
   */
  refresh(tiles: readonly number[] | null): readonly number[] | null {
    const map = this.#map;
    const count = tiles?.length ?? map.terrain.length;
    let rivers = false;
    let built = false;
    for (let n = 0; n < count; n++) {
      const i = tiles ? tiles[n]! : n;
      rivers ||= map.terrain[i] !== this.#terrain[i];
      built ||= this.#near[i] === 1;
    }
    if (!rivers && !built && tiles) return tiles;
    if (rivers) {
      this.#terrain.set(map.terrain);
      this.#fords = findFords(map);
    }
    const was = this.#mask.slice();
    this.#lay();
    if (!tiles || rivers) return null;
    const moved: number[] = [];
    for (let i = 0; i < was.length; i++) {
      if (was[i] !== this.#mask[i]) moved.push(i);
    }
    return moved.length === 0 ? tiles : [...tiles, ...moved];
  }

  /** Work out which fords are drawn, from what stands on them. */
  #lay(): void {
    const map = this.#map;
    const {size} = map;
    this.#mask.fill(0);
    this.#near.fill(0);
    const drawn: Ford[] = [];
    for (const ford of this.#fords) {
      const room = Math.ceil(Math.max(ford.width, ford.length) / 2 + 3);
      const zone: number[] = [];
      for (
        let ty = Math.floor(ford.y - room);
        ty <= Math.ceil(ford.y + room);
        ty++
      ) {
        for (
          let tx = Math.floor(ford.x - room);
          tx <= Math.ceil(ford.x + room);
          tx++
        ) {
          if (!inBounds(tx, ty, size)) continue;
          const dx = tx + 0.5 - ford.x;
          const dy = ty + 0.5 - ford.y;
          if (
            Math.abs(dx * ford.along.x + dy * ford.along.y) <=
              ford.width / 2 + 1 &&
            Math.abs(dx * ford.across.x + dy * ford.across.y) <=
              ford.length / 2 + BANK + 1.5
          ) {
            zone.push(tileIdx(tx, ty, size));
          }
        }
      }
      for (const i of zone) this.#near[i] = 1;
      // No building stands on a river: it is given up where one does.
      if (zone.some(i => map.buildingAt[i] !== -1)) continue;
      for (const i of ford.tiles) this.#mask[i] = 1;
      drawn.push(ford);
    }
    setFordWater(map, this.#mask);
    // The bridges stand on the ground as it is drawn with the river laid.
    // A ford no bridge fits (none is its length, or something stands in
    // every place it would go) is not drawn as water: nobody would be seen
    // to walk across a river.
    this.#bridges = [];
    for (const ford of drawn) {
      const bridge = bridgeOver(map, ford);
      if (bridge) this.#bridges.push(bridge);
      else for (const i of ford.tiles) this.#mask[i] = 0;
    }
    this.version++;
  }
}
