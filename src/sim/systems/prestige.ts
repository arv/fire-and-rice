/**
 * Prestige and the shogunate (hand-off section 11).
 *
 * `prestige` on a player record is the one score. This file adds to it for
 * samurai who reach rank 4 and for castles held. A tea ceremony's share is
 * added where the ceremony is held (the tier III economy).
 *
 * A samurai is counted once, the first tick he is seen at that rank, however
 * he got there: whoever promotes him need not tell this file. What he earned
 * is not taken back when he dies.
 *
 * The countdown: the seat that leads alone with PRESTIGE_GOAL or more starts
 * it, and wins if it still leads alone and holds a castle when it ends.
 * Otherwise the countdown lapses. A seat whose countdown has lapsed starts
 * another only while it holds a castle, or it would announce one after
 * another that it cannot win.
 */
import {
  PRESTIGE_COUNTDOWN_TICKS,
  PRESTIGE_GOAL,
  PRESTIGE_PER_CASTLE_MINUTE,
  PRESTIGE_PER_RANK4_SAMURAI,
  PRESTIGE_SAMURAI_RANK,
} from '../defs/prestige.ts';
import {minutes} from '../defs/time.ts';
import {EVERYONE} from '../events.ts';
import * as Event from '../ids/eventKindEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {dict, int} from '../schema.ts';
import {emit, isDead, type Unit, type World} from '../world.ts';
import {seatsOfPower} from './conquest.ts';
import {countsAsDefeated} from './submission.ts';
import {defineSlice, getSlice} from './system.ts';

/** The samurai already counted, by unit id. */
export const honouredSlice = defineSlice(
  'victory.honoured',
  dict(int(1)),
  () => new Map<number, number>(),
);

/** By seat: castle-ticks held that have not yet made a whole point. */
export const castleTimeSlice = defineSlice(
  'victory.castleTime',
  dict(int(0)),
  () => new Map<Owner, number>(),
);

/** The seats whose countdown has lapsed. */
export const lapsedSlice = defineSlice(
  'victory.lapsed',
  dict(int(1)),
  () => new Map<Owner, number>(),
);

const CASTLE_POINT_TICKS = minutes(1) / PRESTIGE_PER_CASTLE_MINUTE;

function honourSamurai(world: World): void {
  const honoured = getSlice(world, honouredSlice);
  for (const u of world.units.values()) {
    if (u.kind !== UnitTypeId.samurai || u.rank < PRESTIGE_SAMURAI_RANK) {
      continue;
    }
    if (isDead(u) || honoured.has(u.id)) continue;
    const player = world.players[u.owner];
    if (!player?.alive) continue;
    honoured.set(u.id, 1);
    player.prestige += PRESTIGE_PER_RANK4_SAMURAI;
  }
}

/** Whether a decided match was won by a countdown that ran out; if not, by
 * conquest. */
export function wonByPrestige(outcome: World['outcome']): boolean {
  return outcome.winner !== NO_ID && outcome.countdownBy === outcome.winner;
}

export function forgetSamurai(world: World, unit: Unit): void {
  getSlice(world, honouredSlice).delete(unit.id);
}

/** One point for every minute each castle has been held. Counted in whole
 * ticks, so that no fraction is lost to rounding. */
function honourCastles(world: World): void {
  const time = getSlice(world, castleTimeSlice);
  for (const [owner, {castles}] of seatsOfPower(world)) {
    const player = world.players[owner];
    if (!player?.alive || castles === 0) continue;
    let held = (time.get(owner) ?? 0) + castles;
    while (held >= CASTLE_POINT_TICKS) {
      held -= CASTLE_POINT_TICKS;
      player.prestige++;
    }
    time.set(owner, held);
  }
}

export function tickPrestige(world: World): void {
  honourSamurai(world);
  honourCastles(world);
}

/** The seat still in the running with more prestige than every other such
 * seat, or -1 where two share the most. */
export function prestigeLeader(world: World): Owner {
  let leader: Owner = NO_ID;
  let best = -1;
  for (const p of world.players) {
    if (countsAsDefeated(p)) continue;
    if (p.prestige > best) {
      best = p.prestige;
      leader = p.id;
    } else if (p.prestige === best) leader = NO_ID;
  }
  return leader;
}

function holdsCastle(world: World, owner: Owner): boolean {
  return (seatsOfPower(world).get(owner)?.castles ?? 0) > 0;
}

/**
 * Move the countdown on: start one, let one lapse, or say who has won by it
 * (-1 = nobody yet). The countdown that wins stays on the outcome.
 */
export function judgeCountdown(world: World): Owner {
  const {outcome} = world;
  if (outcome.conquestOnly) return NO_ID;
  const lapsed = getSlice(world, lapsedSlice);
  const running = outcome.countdownBy;
  if (running !== NO_ID) {
    const seat = world.players[running]!;
    if (!countsAsDefeated(seat)) {
      if (world.tick < outcome.countdownEnd) return NO_ID;
      if (prestigeLeader(world) === running && holdsCastle(world, running)) {
        return running;
      }
      lapsed.set(running, 1);
    }
    outcome.countdownBy = NO_ID;
    outcome.countdownEnd = NO_ID;
  }
  const leader = prestigeLeader(world);
  if (leader === NO_ID) return NO_ID;
  if (world.players[leader]!.prestige < PRESTIGE_GOAL) return NO_ID;
  if (lapsed.has(leader) && !holdsCastle(world, leader)) return NO_ID;
  outcome.countdownBy = leader;
  outcome.countdownEnd = world.tick + PRESTIGE_COUNTDOWN_TICKS;
  emit(world, {
    kind: Event.prestigeCountdown,
    playerId: EVERYONE,
    leader,
    endTick: outcome.countdownEnd,
  });
  return NO_ID;
}
