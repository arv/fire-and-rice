/**
 * Plunder, where a mission allows it (defs/missions.ts, `plunder`): soldiers
 * who stand at an enemy granary with nobody to fight carry its rice off. A
 * raid takes rice and burns nothing: the granary stands, emptier.
 *
 * Each soldier at the wall does a second's work a second, and
 * PLUNDER_SECONDS of work between them is one rice gone. It is gone for
 * good: the men have it on their backs, and nobody gets it back by killing
 * them. Rice a carrier of the granary's own seat is on its way to fetch is
 * left for that carrier.
 *
 * What each seat has taken and lost is kept for the mission's goals.
 */
import {addGoods} from '../defs/goods.ts';
import {missionDef} from '../defs/missions.ts';
import {TICKS_PER_SECOND} from '../defs/time.ts';
import {unitDef} from '../defs/units.ts';
import {footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import type {Owner} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {dict, int} from '../schema.ts';
import {isDead, type Building, type World} from '../world.ts';
import {wallDistance} from './combatRules.ts';
import {bookings, unreserved, type Bookings} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {mayAssault} from './peace.ts';
import {defineSlice, getSlice, type System} from './system.ts';

/** A soldier's seconds at the wall for each rice (guess). */
export const PLUNDER_SECONDS = 20;
/** How near the wall a soldier has to stand, in tiles. */
export const PLUNDER_REACH = 2.5;

/** By seat: the rice it has carried off from others. */
export const plunderTakenSlice = defineSlice(
  'plunder.taken',
  dict(int(0)),
  () => new Map<Owner, number>(),
  {addedLater: true},
);

/** By seat: the rice others have carried off from it. */
export const plunderLostSlice = defineSlice(
  'plunder.lost',
  dict(int(0)),
  () => new Map<Owner, number>(),
  {addedLater: true},
);

/** By granary: the seconds of work done toward its next rice. */
export const plunderWorkSlice = defineSlice(
  'plunder.work',
  dict(int(0)),
  () => new Map<number, number>(),
  {addedLater: true},
);

export function plunderTaken(world: World, seat: Owner): number {
  return getSlice(world, plunderTakenSlice).get(seat) ?? 0;
}

export function plunderLost(world: World, seat: Owner): number {
  return getSlice(world, plunderLostSlice).get(seat) ?? 0;
}

function add(tally: Map<Owner, number>, seat: Owner, n: number): void {
  tally.set(seat, (tally.get(seat) ?? 0) + n);
}

/** The seats with idle hands at this granary's wall, a soldier each. */
function handsAt(world: World, granary: Building): Owner[] {
  const wall = footprintOf(granary);
  const hands: Owner[] = [];
  for (const u of world.units.values()) {
    if (u.owner === granary.owner || isDead(u) || u.inside) continue;
    if (!unitDef(u.kind).soldier || u.action === Action.fight) continue;
    if (wallDistance(u, wall) > PLUNDER_REACH) continue;
    if (mayAssault(world, u.owner, granary.owner)) hands.push(u.owner);
  }
  return hands;
}

function tickPlunder(world: World): void {
  if (world.tick % TICKS_PER_SECOND !== 0) return;
  if (!missionDef(world.missionId)?.plunder) return;
  const work = getSlice(world, plunderWorkSlice);
  let booked: Bookings | undefined;
  for (const b of world.buildings.values()) {
    if (b.dead || b.type !== B.granary || b.state !== State.built) continue;
    const hands = handsAt(world, b);
    if (hands.length === 0) {
      work.delete(b.id);
      continue;
    }
    booked ??= bookings(world);
    let done = (work.get(b.id) ?? 0) + hands.length;
    const rice = Math.min(
      Math.floor(done / PLUNDER_SECONDS),
      Math.max(0, unreserved(booked, b, Good.rice)),
    );
    if (rice > 0) {
      addGoods(b.stock, Good.rice, -rice);
      consume(world, b.owner, Good.rice, rice);
      add(getSlice(world, plunderLostSlice), b.owner, rice);
      // The seat with most hands there has it; ties to the lower seat.
      const by = [...new Set(hands)].sort(
        (p, q) =>
          hands.filter(h => h === q).length -
            hands.filter(h => h === p).length || p - q,
      )[0]!;
      add(getSlice(world, plunderTakenSlice), by, rice);
    }
    done %= PLUNDER_SECONDS;
    work.set(b.id, done);
  }
}

export function plunderSystem(): System {
  return {
    name: 'plunder',
    slices: [plunderTakenSlice, plunderLostSlice, plunderWorkSlice],
    tick: tickPlunder,
  };
}
