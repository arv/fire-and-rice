/**
 * Stipends not yet paid, and what that does to an army. policies.ts adds
 * what soldiers earn and pays it; damage.ts, fortifications.ts and ranks.ts
 * ask here whether a seat's army is unpaid. The slice has a file of its own
 * so that none of those has to import policies.ts.
 *
 * While a seat owes a whole rice, all its soldiers deal less damage, do not
 * heal and gain no ranks (Erik, 2026-12-01: "Army fights weaker").
 */
import {STIPEND_SHARES} from '../defs/policies.ts';
import type {Owner} from '../ids/types.ts';
import {dict, int} from '../schema.ts';
import type {World} from '../world.ts';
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
