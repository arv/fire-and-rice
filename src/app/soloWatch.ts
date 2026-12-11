/**
 * What a solo match shows of itself to the seat watching it: what that seat
 * has seen, as it last saw it, as a networked match does
 * (src/protocol/seatMemory.ts). Here the sim worker holds the world, so it is
 * the worker that keeps the memory, and the screen's mirror holds nothing
 * else: a panel or a picture cannot show what the seat has not seen.
 *
 * Nothing is held back of what is in sight. That is the server's, against a
 * client that cheats; a solo player has only their own match to spoil.
 *
 * A replay keeps every seat's memory from its start, so that it can be
 * watched as any of them, and can be watched with no fog at all.
 */
import type {BuildingSnap, MapSnapshot} from '../protocol/messages.ts';
import {
  buildingsById,
  landscapeMemory,
  SeatMemory,
  seesAll,
} from '../protocol/seatMemory.ts';
import {buildingTeller, snapMap} from '../protocol/snapshot.ts';
import {tileCount} from '../shared/grid.ts';
import {footprintOf, forEachFootprintTile} from '../sim/footprint.ts';
import type {EntityId, Owner} from '../sim/ids/types.ts';
import {MIRRORED_GRIDS} from '../sim/map.ts';
import type {MapDelta, World} from '../sim/world.ts';

/** What the screen is owed to show the match as its seat knows it. */
export interface Shown {
  buildings: BuildingSnap[];
  /** The ground that is news to the seat. */
  mapDeltas: MapDelta[];
  /** The whole of the ground, where what the screen holds is not what this
   * seat knows with news missing: at the start, on another seat, and when
   * the fog goes or comes back. */
  fullMap?: MapSnapshot;
  /** With `fullMap`, the ground the seat has ever seen. None where it is
   * shown everything. */
  explored?: Uint8Array;
}

/**
 * The memory of a seat that takes up a match of which only its explored
 * ground was kept: a save, or a replay that starts from one. What it saw
 * there was not kept, so the explored ground and the rival buildings on it
 * are taken as they stand, and are remembered from then on like any other.
 * With no ground explored this is the memory a new match starts with.
 */
function resumedMemory(
  world: World,
  seat: Owner,
  snaps: ReadonlyMap<EntityId, BuildingSnap>,
  explored: Uint8Array | undefined,
): SeatMemory {
  const memory = new SeatMemory(landscapeMemory(world));
  if (!explored) return memory;
  const {map} = world;
  for (let i = 0; i < tileCount(map.size); i++) {
    if (!explored[i]) continue;
    memory.vision.explored[i] = 1;
    for (const grid of MIRRORED_GRIDS) memory.known[grid][i] = map[grid][i]!;
  }
  for (const snap of snaps.values()) {
    if (snap.owner === seat) continue;
    let known = false;
    forEachFootprintTile(footprintOf(snap), (x, y) => {
      known ||= memory.vision.hasExplored(x, y);
    });
    if (known) memory.lastSeen.set(snap.id, snap);
  }
  return memory;
}

export class SoloWatch {
  readonly #memories = new Map<Owner, SeatMemory>();
  #seat: Owner;
  #fog = true;
  /** Whose ground the screen holds, and whether it is all the ground there
   * is. Null until it has been shown any. */
  #held: {seat: Owner; open: boolean} | null = null;
  /** For a screen that holds all the ground: what has changed of it since
   * it was last shown. */
  #changed: MapDelta[] = [];

  /**
   * `explored` is the ground the viewer had seen when a match that is taken
   * up again was left. `others` are the seats it may also be watched as.
   */
  constructor(
    world: World,
    viewer: Owner,
    explored?: Uint8Array,
    others: readonly Owner[] = [],
  ) {
    this.#seat = viewer;
    const snaps = buildingsById(world);
    for (const seat of new Set([viewer, ...others])) {
      this.#memories.set(
        seat,
        resumedMemory(
          world,
          seat,
          snaps,
          seat === viewer ? explored : undefined,
        ),
      );
    }
    // A seat sees its own village before it is shown anything.
    this.look(world, []);
  }

  /**
   * Every seat looks around. For each tick of the world, with the ground
   * that changed in it: what a seat remembers must not depend on how fast
   * the match is run or how often its screen is told of it, or a replay
   * would not remember what its match did.
   */
  look(world: World, deltas: readonly MapDelta[]): void {
    const tell = buildingTeller(world);
    for (const [seat, memory] of this.#memories) {
      memory.look(world, seat, tell);
      memory.observeChanges(world, deltas);
    }
    if (this.#held?.open) this.#changed.push(...deltas);
  }

  /** The ground a seat has ever seen, for a save to take up again. */
  explored(seat: Owner): Uint8Array {
    return this.#memories.get(seat)!.vision.explored;
  }

  /** Whether there is ground to show that the screen has not been shown. */
  get owes(): boolean {
    return this.#held?.open
      ? this.#changed.length > 0
      : this.#memories.get(this.#seat)!.owedTiles.size > 0;
  }

  /** Show the match as another seat knows it, with its fog or with none.
   * False for a seat whose memory is not kept. The next showing is of the
   * whole of it, even of the seat already shown: the screen starts that
   * seat's fog over when it is answered. */
  watch(seat: Owner, fog: boolean): boolean {
    if (!this.#memories.has(seat)) return false;
    this.#seat = seat;
    this.#fog = fog;
    this.#held = null;
    return true;
  }

  /** What the screen is owed, to hold the match as the seat watching knows
   * it now. */
  show(world: World): Shown {
    const seat = this.#seat;
    const memory = this.#memories.get(seat)!;
    // The fog's end, as the server has it: nothing is hidden from a seat
    // that is out of the match, or once the match is decided.
    const open = !this.#fog || seesAll(world, seat);
    const whole = this.#held?.seat !== seat || this.#held.open !== open;
    this.#held = {seat, open};
    const news = memory.takeTiles();
    const changed = this.#changed;
    this.#changed = [];
    const snaps = buildingsById(world);
    if (open) {
      return {
        buildings: [...snaps.values()],
        mapDeltas: whole ? [] : changed,
        ...(whole ? {fullMap: snapMap(world)} : {}),
      };
    }
    return {
      buildings: memory.shownBuildings(seat, snaps),
      mapDeltas: whole ? [] : news,
      ...(whole
        ? {fullMap: memory.known, explored: memory.vision.explored}
        : {}),
    };
  }
}
