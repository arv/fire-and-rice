/**
 * What buildings ask carriers for on account of people (task 2B), on top of
 * their recipes: food for heavy work and rice for a castle's recruits. The
 * matcher (logisticsMatch.ts) turns each into wants.
 */
import {
  CASTLE_RICE_ON_HAND,
  FOOD_GOODS,
  HEAVY_FOOD_ON_HAND,
} from '../defs/economy.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {ConsumerId, GoodId} from '../ids/types.ts';
import type {Building, World} from '../world.ts';
import {isHeavyWork, mealsLeft} from './heavyFood.ts';
import {inbound, isStore, type Bookings} from './logisticsJobs.ts';
import {recruitsSettlers} from './population.ts';

export interface Need {
  /** Any of these will do: they share the numbers below. */
  goods: readonly GoodId[];
  /** Whom it competes as in the player's distribution order. */
  consumer: ConsumerId;
  /** How many more it would take. */
  want: number;
  /** How many of those it has nothing to work with without. */
  urgent: number;
}

/** What is among a building's inputs or on the way, of these goods. */
function coming(
  booked: Bookings,
  b: Building,
  goods: readonly GoodId[],
): number {
  let n = 0;
  for (const good of goods) {
    n += (b.inputs[good] ?? 0) + inbound(booked, b.id, good);
  }
  return n;
}

const RICE: readonly GoodId[] = [Good.rice];

export function peopleNeeds(
  world: World,
  booked: Bookings,
  b: Building,
): Need[] {
  const out: Need[] = [];
  if (isHeavyWork(b)) {
    const have = coming(booked, b, FOOD_GOODS);
    out.push({
      goods: FOOD_GOODS,
      consumer: Consumer.workerFood,
      want: HEAVY_FOOD_ON_HAND - have,
      urgent: (mealsLeft(world, b) > 0 ? 0 : 1) - have,
    });
  }
  // The headquarters pays from its own shelves; a castle is brought rice.
  if (recruitsSettlers(b) && !isStore(b)) {
    const have = coming(booked, b, RICE);
    out.push({
      goods: RICE,
      consumer: Consumer.recruitment,
      want: CASTLE_RICE_ON_HAND - have,
      urgent: 1 - have,
    });
  }
  return out;
}
