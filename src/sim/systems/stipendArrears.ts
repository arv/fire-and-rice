/**
 * Stipends not yet paid, and what that does to an army. policies.ts adds
 * what soldiers earn and pays it; damage.ts, fortifications.ts and ranks.ts
 * ask here whether a seat's army is unpaid. The slice has a file of its own
 * so that none of those has to import policies.ts.
 *
 * While a seat owes a whole rice, all its soldiers deal less damage, do not
 * heal and gain no ranks (Erik, 2026-12-01: "Army fights weaker"). The seat
 * is told when it starts to owe: once each time, and not again until a
 * while after the last.
 */
import {STIPEND_NEWS_GAP_TICKS, STIPEND_SHARES} from '../defs/policies.ts';
import * as Event from '../ids/eventKindEnum.ts';
import type {Owner} from '../ids/types.ts';
import {bool, dict, int, record} from '../schema.ts';
import {emit, type World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

/** By seat: stipends earned and not yet paid, in shares of a rice. */
export const stipendSlice = defineSlice(
  'policies.stipends',
  dict(int(0)),
  () => new Map<Owner, number>(),
);

/** The whole rice a seat's soldiers are owed and have not had. */
export function stipendOwed(world: World, owner: Owner): number {
  return Math.floor(
    (getSlice(world, stipendSlice).get(owner) ?? 0) / STIPEND_SHARES,
  );
}

export function isUnpaid(world: World, owner: Owner): boolean {
  return stipendOwed(world, owner) > 0;
}

const TOLD = record({tick: int(0), unpaid: bool()});

/** By seat: when it was last told of arrears, and whether it still owes. */
export const arrearsNewsSlice = defineSlice(
  'policies.arrearsNews',
  dict(TOLD),
  () => new Map<Owner, {tick: number; unpaid: boolean}>(),
  {addedLater: true},
);

/** Tell each seat that has started to owe since it was last told. */
export function tellArrears(world: World): void {
  const told = getSlice(world, arrearsNewsSlice);
  for (const owner of getSlice(world, stipendSlice).keys()) {
    if (!world.players[owner]?.alive) continue;
    const owed = stipendOwed(world, owner);
    const last = told.get(owner);
    if (owed === 0) {
      if (last) last.unpaid = false;
    } else if (
      !last ||
      (!last.unpaid && world.tick - last.tick >= STIPEND_NEWS_GAP_TICKS)
    ) {
      told.set(owner, {tick: world.tick, unpaid: true});
      emit(world, {kind: Event.stipendsUnpaid, playerId: owner, owed});
    }
  }
}
