/**
 * What is on its way by sea (shipping.ts runs it): goods waiting on a quay,
 * goods aboard, and the boats. Logistics reads this, so that goods shipped
 * to a building count as coming to it.
 *
 * Goods waiting are in their harbour's `quay` pile, and the lines here say
 * where each is bound. Goods aboard are in no pile: the lines are all there
 * is of them (logisticsLedger.ts counts them).
 */
import {addGoods, GOOD_IDS} from '../defs/goods.ts';
import {NO_ID} from '../ids/types.ts';
import type {EntityId, GoodId, Owner} from '../ids/types.ts';
import {dict, int, list, oneOf, record, type Infer} from '../schema.ts';
import {isDead, type Building, type Unit, type World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

const CONSIGNMENT = record({
  good: oneOf(GOOD_IDS),
  count: int(1),
  /** The harbour a boat takes it to. */
  to: int(),
  /** The building it is wanted at, which may since have gone. */
  dest: int(),
  /** The tick it was put on the quay. */
  since: int(0),
});
export type Consignment = Infer<typeof CONSIGNMENT>;

/** By harbour: what waits on its quay, first come first. */
export const quaySlice = defineSlice(
  'shipping.quay',
  dict(list(CONSIGNMENT)),
  () => new Map<EntityId, Consignment[]>(),
);

/** By boat: what it has aboard, all of it for one harbour. */
export const cargoSlice = defineSlice(
  'shipping.cargo',
  dict(list(CONSIGNMENT)),
  () => new Map<EntityId, Consignment[]>(),
);

const BOAT = record({
  /** The harbour it belongs to. */
  home: int(),
  /** The harbour it lies at, or -1 while sailing. */
  at: int(),
  /** The harbour it is sailing to, or -1. */
  bound: int(),
});
export type BoatState = Infer<typeof BOAT>;

export const boatsSlice = defineSlice(
  'shipping.boats',
  dict(BOAT),
  () => new Map<EntityId, BoatState>(),
);

/** Whether a boat lies at its own harbour with nothing aboard. Only such a
 * boat fetches imports, and while its harbour is buying it is out doing so
 * (harbour.ts), though it is still put down as lying at home. */
export function lyingAtHome(
  world: World,
  id: EntityId,
  boat: BoatState,
): boolean {
  return (
    boat.at === boat.home &&
    boat.bound === NO_ID &&
    !getSlice(world, cargoSlice).get(id)?.length
  );
}

export interface OwnBoat {
  unit: Unit;
  state: BoatState;
}

/** Every boat that is afloat, by the harbour it belongs to. */
export function boatsByHome(world: World): Map<EntityId, OwnBoat> {
  const out = new Map<EntityId, OwnBoat>();
  for (const [id, state] of getSlice(world, boatsSlice)) {
    const unit = world.units.get(id);
    if (unit && !isDead(unit)) out.set(state.home, {unit, state});
  }
  return out;
}

/** A carrier has set goods down on a harbour's quay. */
export function putOnQuay(
  world: World,
  harbour: Building,
  line: Omit<Consignment, 'since'>,
): void {
  addGoods(harbour.quay, line.good, line.count);
  const quays = getSlice(world, quaySlice);
  let lines = quays.get(harbour.id);
  if (!lines) quays.set(harbour.id, (lines = []));
  lines.push({...line, since: world.tick});
}

export function loadOf(lines: readonly {count: number}[]): number {
  return lines.reduce((n, line) => n + line.count, 0);
}

/** Every line at sea or waiting to be. */
export function* consignments(world: World): Iterable<Consignment> {
  for (const lines of getSlice(world, quaySlice).values()) yield* lines;
  for (const lines of getSlice(world, cargoSlice).values()) yield* lines;
}

/** How many of a good a seat has aboard its boats. */
export function aboard(world: World, owner: Owner, good: GoodId): number {
  let n = 0;
  for (const [boat, lines] of getSlice(world, cargoSlice)) {
    if (world.units.get(boat)?.owner !== owner) continue;
    for (const line of lines) if (line.good === good) n += line.count;
  }
  return n;
}
