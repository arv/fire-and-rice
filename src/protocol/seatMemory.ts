/**
 * What a seat has seen of the match, which is all that it is shown.
 *
 * Two rules, the same wherever the world is held (the server for a networked
 * match, the sim worker for a solo one):
 * - units by *current* visibility: a raider you saw a minute ago is gone
 * - ground and buildings by *memory*, frozen at last sight: a camp does not
 *   walk away, but nor do you watch it being built from across the map
 *
 * A seat's memory of the ground is a copy of the map's mirrored grids
 * (`known`): the landscape as the match began, changed only where the seat
 * has looked. Every tile a seat is shown comes out of that copy, so felled
 * trees, levelled sites and rival walls stay unknown until somebody goes and
 * sees them.
 */
import {tileCount} from '../shared/grid.ts';
import {
  footprintOf,
  forEachFootprintTile,
  type Facing,
} from '../sim/footprint.ts';
import * as MatchState from '../sim/ids/matchStateEnum.ts';
import type {BuildingTypeId, EntityId, Owner} from '../sim/ids/types.ts';
import {inPlayArea, MIRRORED_GRIDS, tileBlocks} from '../sim/map.ts';
import {SeatVision} from '../sim/visibility.ts';
import type {Building, MapDelta, World} from '../sim/world.ts';
import type {BuildingSnap, MapSnapshot} from './messages.ts';
import {snapBuildings, snapMap} from './snapshot.ts';

/** Tells a building as it is, to be remembered. */
export type BuildingTeller = (b: Building) => BuildingSnap;

export class SeatMemory {
  readonly vision: SeatVision;
  /** The map as this seat knows it: see the top of this file. */
  readonly known: MapSnapshot;
  /** Rival buildings as this seat last saw them, by id. */
  readonly lastSeen = new Map<EntityId, BuildingSnap>();
  /** Tiles whose news in `known` the seat has yet to be shown. */
  readonly owedTiles = new Set<number>();
  readonly #keep: (b: BuildingSnap) => BuildingSnap;

  /**
   * `known` is landscapeMemory() of the match, or what was kept of a memory.
   * `keep` is what of a rival's building the seat may be shown at all: all
   * that is told of it, unless whoever holds the world says less.
   */
  constructor(
    known: MapSnapshot,
    keep: (b: BuildingSnap) => BuildingSnap = b => b,
  ) {
    this.known = known;
    this.vision = new SeatVision(known.size);
    this.#keep = keep;
  }

  /** Look around: work out what the seat sees now, and remember the ground
   * that has come into sight and the rival buildings in it, as `tell` tells
   * them. */
  look(world: World, seatId: Owner, tell: BuildingTeller): void {
    this.vision.recompute(world, seatId);
    // Newly lit ground: a delta only fires when a tile *changes*, so land
    // built on while the seat was not looking would stay wrong forever.
    for (const idx of this.vision.revealed) this.observeTile(world, idx);
    this.observeBuildings(world, seatId, tell);
  }

  /** The seat is looking at this tile: remember it, and owe it any news
   * there. Ground that is as the seat remembers owes nothing, so wandering
   * sight circles cost no frames in a quiet match. */
  observeTile(world: World, idx: number): void {
    const {map} = world;
    const {known} = this;
    let news = false;
    for (const grid of MIRRORED_GRIDS) {
      if (known[grid][idx] !== map[grid][idx]) {
        known[grid][idx] = map[grid][idx]!;
        news = true;
      }
    }
    if (news) this.owedTiles.add(idx);
  }

  /** The fog lifts: the seat is looking at all the ground there is. */
  observeAll(world: World): void {
    for (let idx = 0; idx < tileCount(world.map.size); idx++) {
      this.observeTile(world, idx);
    }
  }

  /** Of the ground that has changed, remember what the seat can see: ground
   * it has just walked into came in with `look`. And the ground that names a
   * building the seat is shown no more, in sight or not: its own, come down,
   * may have been all that watched there. */
  observeChanges(world: World, deltas: readonly MapDelta[]): void {
    for (const d of deltas) {
      if (this.vision.visible[d.idx] || this.#bereft(world, d.idx)) {
        this.observeTile(world, d.idx);
      }
    }
  }

  /** Whether the seat knows a building on a tile that neither stands nor is
   * one it remembers. */
  #bereft(world: World, idx: number): boolean {
    const id = this.known.buildingAt[idx]!;
    return id !== -1 && !world.buildings.has(id) && !this.lastSeen.has(id);
  }

  /** Keep the memory of rival buildings: one in sight is remembered as this
   * seat is told it, and one seen to be gone is forgotten. */
  observeBuildings(world: World, seatId: Owner, tell: BuildingTeller): void {
    for (const b of world.buildings.values()) {
      if (b.owner !== seatId && this.#inSight(b)) {
        this.lastSeen.set(b.id, this.#keep(tell(b)));
      }
    }
    this.forgetGone(world);
  }

  /** Forget the rival buildings remembered whose ground is in sight and that
   * stand no more. Destroyed out of sight, the memory holds until the seat
   * looks again. Wherever the ground is learnt by a sight, this must be
   * asked by the same sight, or the seat knows a building on ground it
   * knows to be bare. */
  forgetGone(world: World): void {
    for (const [id, b] of this.lastSeen) {
      if (!world.buildings.has(id) && this.#inSight(b))
        this.lastSeen.delete(id);
    }
  }

  /** The buildings this seat may be shown, of `snaps`: its own as they are,
   * and rivals' as it last saw them. */
  shownBuildings(
    seatId: Owner,
    snaps: ReadonlyMap<EntityId, BuildingSnap>,
  ): BuildingSnap[] {
    const own: BuildingSnap[] = [];
    for (const snap of snaps.values()) {
      if (snap.owner === seatId) own.push(snap);
    }
    return [...own, ...this.lastSeen.values()];
  }

  /** The owed tiles as the seat knows them, which are then owed no longer.
   * From the memory: ground that went dark while owed is shown as it was
   * seen, not as it is. */
  takeTiles(): MapDelta[] {
    const out: MapDelta[] = [];
    for (const idx of this.owedTiles) {
      const delta = {idx} as MapDelta;
      for (const grid of MIRRORED_GRIDS) delta[grid] = this.known[grid][idx]!;
      out.push(delta);
    }
    this.owedTiles.clear();
    return out;
  }

  /** A building shows as soon as any tile under it does: its walls reach the
   * seat's map tile by tile, and the two must agree. */
  #inSight(b: {
    type: BuildingTypeId;
    x: number;
    y: number;
    facing: Facing;
  }): boolean {
    let seen = false;
    forEachFootprintTile(footprintOf(b), (x, y) => {
      seen ||= this.vision.canSee(x, y);
    });
    return seen;
  }
}

/**
 * What every seat knows before it has looked anywhere: the shape of the
 * land and what grows or lies on it, without which the map reads as a void,
 * and nothing anybody has built. Only a world that has not ticked may be
 * asked: later the landscape itself tells a rival's story.
 *
 * `blocked` is rebuilt rather than copied, because a tile blocked on open
 * ground is a building by elimination.
 */
export function landscapeMemory(world: World): MapSnapshot {
  const map = snapMap(world);
  for (let i = 0; i < tileCount(map.size); i++) {
    map.buildingAt[i] = -1;
    map.pathLevel[i] = 0;
    const x = i % map.size;
    const y = (i / map.size) | 0;
    map.blocked[i] =
      !inPlayArea(map, x, y) || tileBlocks(map.terrain[i]!, map.node[i]!)
        ? 1
        : 0;
  }
  return map;
}

/** Every live building as it is told, by id: snapped once for all the
 * seats there are to show them to. */
export function buildingsById(world: World): Map<EntityId, BuildingSnap> {
  return new Map(snapBuildings(world).map(b => [b.id, b]));
}

/**
 * The fallen see everything: an eliminated seat can act on nothing, so
 * there is nothing left to hide, and spectating a black map is no
 * consolation prize. A decided match is the same case for every seat at
 * once, and the one where it matters most: a seat beaten by a monument it
 * never scouted is owed a look at the thing that beat it.
 */
export function seesAll(world: World, seatId: Owner): boolean {
  // Every seat is a player of its world.
  return (
    world.outcome.state === MatchState.over || !world.players[seatId]!.alive
  );
}
