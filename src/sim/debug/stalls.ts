/**
 * Is a seat stuck? The counters the debug overlay shows, and a watchdog that
 * remembers for how long. Old matches looked broken when a computer seat sat
 * on goods it never used, or a building waited for ever at "unreachable"; this
 * is what notices that, in tests and on screen. Read-only: nothing here
 * changes the world.
 */
import {totalGoods} from '../defs/goods.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import type {BuildingStatus, Owner} from '../ids/types.ts';
import {isCarrier, isIdle, isStore} from '../systems/logisticsJobs.ts';
import {isDead, isLaden, type World} from '../world.ts';

/** What a seat has, right now. */
export interface SeatCounters {
  carriers: number;
  /** Carriers with nothing to do. */
  idleCarriers: number;
  /** Goods stacked at doors, waiting for a hand. */
  goodsWaiting: number;
  /** Finished buildings goods can be taken to. */
  stores: number;
  /** Finished buildings by what stops them, `ok` and `paused` left out. */
  stuck: Map<BuildingStatus, number>;
}

export function seatCounters(world: World, seat: Owner): SeatCounters {
  const c: SeatCounters = {
    carriers: 0,
    idleCarriers: 0,
    goodsWaiting: 0,
    stores: 0,
    stuck: new Map(),
  };
  for (const u of world.units.values()) {
    if (u.owner !== seat || !isCarrier(u)) continue;
    c.carriers++;
    if (isIdle(world, u)) c.idleCarriers++;
  }
  for (const b of world.buildings.values()) {
    if (b.dead || b.owner !== seat) continue;
    c.goodsWaiting += totalGoods(b.outputs);
    if (b.state === State.built && isStore(b)) c.stores++;
    if (
      b.state === State.built &&
      b.status !== Status.ok &&
      b.status !== Status.paused
    ) {
      c.stuck.set(b.status, (c.stuck.get(b.status) ?? 0) + 1);
    }
  }
  return c;
}

export interface StallLimits {
  /** Ticks a seat may go with nothing placed, trained, hauled or made. */
  idle: number;
  /** Ticks a finished building may stay at one of the stuck statuses. */
  building: number;
  /** Ticks a pile of goods may lie at a door while carriers idle. */
  carriers: number;
  /** Goods at one door that make a pile. */
  pile: number;
}

export interface Stall {
  seat: Owner;
  kind: 'idle' | 'building' | 'carriers';
  detail: string;
  /** For how long, in ticks. */
  ticks: number;
}

/** The statuses that mean "nobody is going to fix this by waiting". */
const STUCK_STATUSES: readonly BuildingStatus[] = [
  Status.unreachable,
  Status.noWorker,
  Status.outputFull,
];

interface BuildingWatch {
  status: BuildingStatus;
  since: number;
}

interface SeatWatch {
  signature: string;
  signatureSince: number;
  buildings: Map<number, BuildingWatch>;
  /** Doors with a pile, and since when. */
  piles: Map<number, number>;
  idleCarriers: number;
}

/**
 * Call `sample` every so often (every few seconds is plenty) and `stalls`
 * for what has gone on too long. A seat that has lost is not watched: its
 * town standing still is no stall.
 */
export class StallWatch {
  readonly #limits: StallLimits;
  readonly #seats = new Map<Owner, SeatWatch>();

  constructor(limits: StallLimits) {
    this.#limits = limits;
  }

  sample(world: World): void {
    const now = world.tick;
    for (const player of world.players) {
      if (!player.alive) {
        this.#seats.delete(player.id);
        continue;
      }
      let watch = this.#seats.get(player.id);
      const counters = seatCounters(world, player.id);
      const signature = progressOf(world, player.id);
      if (!watch) {
        watch = {
          signature,
          signatureSince: now,
          buildings: new Map(),
          piles: new Map(),
          idleCarriers: 0,
        };
        this.#seats.set(player.id, watch);
      }
      if (watch.signature !== signature) {
        watch.signature = signature;
        watch.signatureSince = now;
      }
      const seen = new Set<number>();
      for (const b of world.buildings.values()) {
        if (b.dead || b.owner !== player.id || b.state !== State.built)
          continue;
        seen.add(b.id);
        const was = watch.buildings.get(b.id);
        if (!was || was.status !== b.status) {
          watch.buildings.set(b.id, {status: b.status, since: now});
        }
      }
      for (const id of watch.buildings.keys()) {
        if (!seen.has(id)) watch.buildings.delete(id);
      }
      // With nowhere to take goods to, a pile is where it must be.
      const hasStore = counters.stores > 0;
      for (const id of seen) {
        const b = world.buildings.get(id)!;
        if (hasStore && totalGoods(b.outputs) >= this.#limits.pile) {
          if (!watch.piles.has(id)) watch.piles.set(id, now);
        } else watch.piles.delete(id);
      }
      for (const id of watch.piles.keys()) {
        if (!seen.has(id)) watch.piles.delete(id);
      }
      watch.idleCarriers = counters.idleCarriers;
    }
  }

  stalls(world: World): Stall[] {
    const out: Stall[] = [];
    const now = world.tick;
    const limits = this.#limits;
    for (const [seat, watch] of this.#seats) {
      if (now - watch.signatureSince > limits.idle) {
        out.push({
          seat,
          kind: 'idle',
          detail: `nothing placed, trained, hauled or made (${watch.signature})`,
          ticks: now - watch.signatureSince,
        });
      }
      for (const [id, was] of watch.buildings) {
        if (
          STUCK_STATUSES.includes(was.status) &&
          now - was.since > limits.building
        ) {
          const b = world.buildings.get(id);
          out.push({
            seat,
            kind: 'building',
            detail:
              `building ${id} (type ${b?.type}) at ${b?.x},${b?.y} stuck ` +
              `at status ${was.status}`,
            ticks: now - was.since,
          });
        }
      }
      if (watch.idleCarriers > 0) {
        for (const [id, since] of watch.piles) {
          if (now - since <= limits.carriers) continue;
          const b = world.buildings.get(id);
          out.push({
            seat,
            kind: 'carriers',
            detail:
              `${watch.idleCarriers} idle carriers, ${totalGoods(b?.outputs ?? {})} ` +
              `goods lying at building ${id} (type ${b?.type})`,
            ticks: now - since,
          });
        }
      }
    }
    return out;
  }
}

/** Everything that moves when a seat is getting on: what it has built, who
 * it has, what it holds. A different string is progress. */
function progressOf(world: World, seat: Owner): string {
  let sites = 0;
  let built = 0;
  let goods = 0;
  let units = 0;
  let trained = 0;
  for (const b of world.buildings.values()) {
    if (b.dead || b.owner !== seat) continue;
    if (b.state === State.built) built++;
    else sites++;
    goods += totalGoods(b.stock) + totalGoods(b.outputs);
  }
  for (const u of world.units.values()) {
    if (u.owner !== seat || isDead(u)) continue;
    units++;
    if (u.profession !== 0) trained++;
  }
  return [
    world.players[seat]!.tier,
    sites,
    built,
    units,
    trained,
    goods,
    // Carried goods count as hauling.
    haulCount(world, seat),
  ].join('/');
}

function haulCount(world: World, seat: Owner): number {
  let n = 0;
  for (const u of world.units.values()) {
    if (u.owner === seat && !isDead(u) && isLaden(u)) n++;
  }
  return n;
}
