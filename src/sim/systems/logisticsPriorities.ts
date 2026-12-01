/**
 * Per good, who comes first where several kinds of building want it: the
 * player's distribution order (hand-off section 3).
 */
import type {CommandOf} from '../commands.ts';
import {CONSUMER_IDS} from '../defs/economy.ts';
import {GOOD_IDS} from '../defs/goods.ts';
import type * as K from '../ids/commandKindEnum.ts';
import type {ConsumerId, GoodId, Owner} from '../ids/types.ts';
import {dict, list, oneOf} from '../schema.ts';
import type {World} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

/** Seat, then good, to that good's consumers, best first. Only what a seat
 * has changed is kept. */
export const prioritiesSlice = defineSlice(
  'logistics.priorities',
  dict(dict(list(oneOf(CONSUMER_IDS), CONSUMER_IDS.length))),
  () => new Map<number, Map<number, ConsumerId[]>>(),
);

export function distributionOf(
  world: World,
  owner: Owner,
  good: GoodId,
): readonly ConsumerId[] {
  return getSlice(world, prioritiesSlice).get(owner)?.get(good) ?? CONSUMER_IDS;
}

/** The orders a seat has given, by good. */
export function distributionsOf(
  world: World,
  owner: Owner,
): Partial<Record<GoodId, ConsumerId[]>> {
  const mine = getSlice(world, prioritiesSlice).get(owner);
  return Object.fromEntries(
    [...(mine ?? [])].map(([good, order]) => [good, [...order]]),
  );
}

/** Where a consumer stands for a good: 0 is first. One left out of the
 * player's list comes after all that are in it. */
export function consumerRank(
  world: World,
  owner: Owner,
  good: GoodId,
  consumer: ConsumerId,
): number {
  const order = distributionOf(world, owner, good);
  const at = order.indexOf(consumer);
  return at >= 0 ? at : order.length + CONSUMER_IDS.indexOf(consumer);
}

export function applySetDistribution(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.setDistribution>,
): void {
  if (!GOOD_IDS.includes(cmd.good)) return;
  const order = [...new Set(cmd.order)].filter(c => CONSUMER_IDS.includes(c));
  const all = getSlice(world, prioritiesSlice);
  let mine = all.get(playerId);
  if (!mine) {
    mine = new Map();
    all.set(playerId, mine);
  }
  mine.set(cmd.good, order);
}
