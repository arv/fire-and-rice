/**
 * What buildings ask carriers for on account of people (task 2B), on top of
 * their recipes: food for heavy work, rice for new settlers, a castle's
 * equipment for soldiers, and sake for garrisons. The matcher
 * (logisticsMatch.ts) turns each into wants.
 */
import {
  AUTO_ARM_GEAR_ON_HAND,
  FOOD_GOODS,
  GARRISON_SAKE_ON_HAND,
  HEAVY_FOOD_ON_HAND,
  RECRUIT_RICE_ON_HAND,
} from '../defs/economy.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {ConsumerId, GoodId, UnitTypeId} from '../ids/types.ts';
import type {Building, World} from '../world.ts';
import {isMilitary, recruitsSettlers} from './garrisons.ts';
import {isHeavyWork, mealsLeft} from './heavyFood.ts';
import {inbound, isStore, type Bookings} from './logisticsJobs.ts';
import {riceToHand} from './population.ts';
import {promotable} from './ranks.ts';
import {unarmedPlaces} from './soldiers.ts';
import {getSlice} from './system.ts';
import {gearOf, traineesSlice} from './trainees.ts';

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

/** The rice the headquarters or a castle wants by it for new settlers. */
export function riceNeed(booked: Bookings, b: Building): Need {
  const have = riceToHand(booked, b) + inbound(booked, b.id, Good.rice);
  return {
    goods: RICE,
    consumer: Consumer.recruitment,
    want: RECRUIT_RICE_ON_HAND - have,
    urgent: 1 - have,
  };
}

/**
 * The equipment a castle wants brought: for each soldier ordered there, and
 * if it keeps the garrisons full, a few spears ahead of those it will arm.
 * Only what is ordered is urgent.
 */
function gearNeeds(world: World, booked: Bookings, b: Building): Need[] {
  const ordered = new Map<GoodId, number>();
  const ahead = new Map<GoodId, number>();
  const add = (to: Map<GoodId, number>, unit: UnitTypeId): void => {
    for (const [good, n] of gearOf(unit)) to.set(good, (to.get(good) ?? 0) + n);
  };
  for (const unit of b.training) add(ordered, unit);
  if (b.keepGarrisons) {
    for (const t of getSlice(world, traineesSlice).values()) {
      if (t.to === b.id && !t.ordered) add(ahead, t.unit);
    }
    const more = Math.min(AUTO_ARM_GEAR_ON_HAND, unarmedPlaces(world, b.owner));
    if (more > 0) {
      ahead.set(Good.spear, (ahead.get(Good.spear) ?? 0) + more);
    }
  }
  const out: Need[] = [];
  for (const good of new Set([...ordered.keys(), ...ahead.keys()])) {
    const have = coming(booked, b, [good]);
    const forOrders = ordered.get(good) ?? 0;
    out.push({
      goods: [good],
      consumer: Consumer.military,
      want: forOrders + (ahead.get(good) ?? 0) - have,
      urgent: Math.min(1, forOrders) - have,
    });
  }
  return out;
}

/** Sake for a garrison with somebody in it who can rise. */
function sakeNeeds(world: World, booked: Bookings, b: Building): Need[] {
  const sake: readonly GoodId[] = [Good.sake];
  const have = coming(booked, b, sake);
  if (have >= GARRISON_SAKE_ON_HAND) return [];
  const rising = Math.min(GARRISON_SAKE_ON_HAND, promotable(world, b).length);
  return [
    {goods: sake, consumer: Consumer.military, want: rising - have, urgent: 0},
  ];
}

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
  // The headquarters arms from its own shelves; a castle is brought gear.
  // (The headquarters asks for its rice alone, without coming here.)
  if (recruitsSettlers(b) && !isStore(b)) {
    out.push(riceNeed(booked, b));
    out.push(...gearNeeds(world, booked, b));
  }
  if (isMilitary(b)) out.push(...sakeNeeds(world, booked, b));
  return out;
}
