/**
 * Submission (hand-off section 11): a computer seat that has been far weaker
 * than a human one for two seasons offers to become its vassal.
 *
 * At the last tick of every season each computer seat is measured against
 * each human one, in two ways:
 *  - army strength: its living soldiers, wherever they are, each counted by
 *    type (SUBMISSION_SOLDIER_WEIGHT) and raised by its rank;
 *  - yearly rice: the rice its paddies have been reaped of in the last four
 *    seasons, this one included. Whether it was kept, eaten or spoiled does
 *    not matter, and rice sent as tribute counts for the seat that grew it
 *    only.
 * Both under SUBMISSION_RATIO of the human's, SUBMISSION_SEASONS ends of
 * season in a row, and the offer is made. It waits until it is answered, or
 * until a season ends with the computer seat no longer that weak. Refused,
 * the count starts over. With several humans each is offered to on its own
 * count, and the first to accept is the lord.
 *
 * A vassal is `lord` on its player record. It stops fighting, but for
 * defending its town (peace.ts), and goes on with everything else. Of the rice it reaps, a share goes straight
 * into its lord's store: goods lie only at buildings, and no carrier works
 * for two seats. It is not eliminated; countsAsDefeated() is for whoever
 * judges the match.
 */
import type {CommandOf} from '../commands.ts';
import {addGoods} from '../defs/goods.ts';
import {isCamp} from '../defs/missions.ts';
import {
  SUBMISSION_RATIO,
  SUBMISSION_SEASONS,
  SUBMISSION_SOLDIER_WEIGHT,
  VASSAL_RICE_TRIBUTE,
} from '../defs/prestige.ts';
import {SEASON_TICKS, SEASONS_PER_YEAR} from '../defs/seasons.ts';
import {unitDef} from '../defs/units.ts';
import type * as K from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import {dict, int, list} from '../schema.ts';
import {emit, isDead, type PlayerState, type World} from '../world.ts';
import {dropOrders, isSoldier} from './garrisons.ts';
import {homeStore} from './logisticsPlaces.ts';
import {forgetIntent, peekOrders} from './ordersState.ts';
import {atRank} from './ranks.ts';
import {defineSlice, getSlice} from './system.ts';

/** By seat: the rice reaped in each of the last four seasons, the one under
 * way first. */
export const harvestsSlice = defineSlice(
  'victory.harvests',
  dict(list(int(0), SEASONS_PER_YEAR)),
  () => new Map<Owner, number[]>(),
);

/** By pairKey(): the ends of season in a row at which the computer seat was
 * weak enough. No entry = none. */
export const streaksSlice = defineSlice(
  'victory.streaks',
  dict(int(1)),
  () => new Map<number, number>(),
);

/** By vassal: the tribute still owed, in hundredths of a rice. */
export const tributeSlice = defineSlice(
  'victory.tribute',
  dict(int(0)),
  () => new Map<Owner, number>(),
);

const TRIBUTE_HUNDREDTHS = Math.round(VASSAL_RICE_TRIBUTE * 100);

/** A seat that winning treats as beaten: eliminated, or somebody's
 * vassal. */
export function countsAsDefeated(player: PlayerState): boolean {
  return !player.alive || player.lord !== NO_ID;
}

export function armyStrength(world: World, owner: Owner): number {
  let strength = 0;
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u) || !isSoldier(u)) continue;
    const weight = SUBMISSION_SOLDIER_WEIGHT[unitDef(u.kind).key] ?? 1;
    strength += atRank(weight, u.rank);
  }
  return strength;
}

export function yearlyRice(world: World, owner: Owner): number {
  const seasons = getSlice(world, harvestsSlice).get(owner) ?? [];
  return seasons.reduce((sum, n) => sum + n, 0);
}

/**
 * `n` rice has been reaped in one of `owner`'s paddies. Counts it, and sends
 * a vassal's lord its share. Returns how much stays at the paddy. A lord
 * with nowhere to put rice gets none.
 */
export function reapedRice(world: World, owner: Owner, n: number): number {
  const harvests = getSlice(world, harvestsSlice);
  const seasons = harvests.get(owner);
  if (seasons) seasons[0] = seasons[0]! + n;
  else harvests.set(owner, [n]);
  const lord = world.players[owner]?.lord ?? NO_ID;
  if (lord === NO_ID) return n;
  const store = homeStore(world, lord, Good.rice);
  if (!store) return n;
  const owed = getSlice(world, tributeSlice);
  const due = (owed.get(owner) ?? 0) + n * TRIBUTE_HUNDREDTHS;
  const sent = Math.min(n, Math.floor(due / 100));
  owed.set(owner, due - sent * 100);
  addGoods(store.stock, Good.rice, sent);
  return n - sent;
}

/** The count is kept for each computer seat against each human one. */
function pairKey(ai: Owner, human: Owner): number {
  // Seats are 0..3.
  return ai * 4 + human;
}

/** Whether the computer seat is under the ratio in both measures. */
function weakEnough(
  measures: readonly {army: number; rice: number}[],
  ai: Owner,
  human: Owner,
): boolean {
  const weak = measures[ai]!;
  const strong = measures[human]!;
  return (
    weak.army < strong.army * SUBMISSION_RATIO &&
    weak.rice < strong.rice * SUBMISSION_RATIO
  );
}

function withdraw(human: PlayerState, ai: Owner): void {
  const at = human.offers.indexOf(ai);
  if (at >= 0) human.offers.splice(at, 1);
}

/** Move the count on for every pair, making and withdrawing offers. */
function judge(world: World): void {
  const streaks = getSlice(world, streaksSlice);
  const measures = world.players.map(p => ({
    army: armyStrength(world, p.id),
    rice: yearlyRice(world, p.id),
  }));
  for (const human of world.players) {
    if (human.kind !== PlayerKind.human) continue;
    for (const ai of world.players) {
      // A band with no town has nothing to swear with.
      if (ai.kind !== PlayerKind.ai || isCamp(world.missionId, ai.id)) continue;
      const key = pairKey(ai.id, human.id);
      if (
        countsAsDefeated(ai) ||
        countsAsDefeated(human) ||
        !weakEnough(measures, ai.id, human.id)
      ) {
        streaks.delete(key);
        withdraw(human, ai.id);
        continue;
      }
      const seasons = Math.min(SUBMISSION_SEASONS, (streaks.get(key) ?? 0) + 1);
      streaks.set(key, seasons);
      if (seasons < SUBMISSION_SEASONS || human.offers.includes(ai.id)) {
        continue;
      }
      human.offers.push(ai.id);
      emit(world, {
        kind: Event.submissionOffered,
        playerId: human.id,
        from: ai.id,
      });
    }
  }
}

/** A year's tally moves on a season: the oldest drops off. */
function nextSeason(world: World): void {
  for (const seasons of getSlice(world, harvestsSlice).values()) {
    seasons.unshift(0);
    if (seasons.length > SEASONS_PER_YEAR) seasons.pop();
  }
}

/** Every soldier of a new vassal lays down what it was doing, where it
 * stands. What anybody else was doing to it ends when next they look
 * (peace.ts). */
function standDown(world: World, vassal: Owner): void {
  for (const unit of world.units.values()) {
    if (unit.owner !== vassal || isDead(unit) || !isSoldier(unit)) continue;
    dropOrders(world, unit);
    unit.abilityOn = false;
    const state = peekOrders(world, unit);
    if (!state) continue;
    forgetIntent(state);
    state.chargeLeft = 0;
  }
}

/** The answer to an offer. Only an offer that is waiting can be answered. */
export function applyAnswerSubmission(
  world: World,
  playerId: Owner,
  cmd: CommandOf<typeof K.answerSubmission>,
): void {
  const human = world.players[playerId]!;
  if (!human.offers.includes(cmd.from)) return;
  const ai = world.players[cmd.from];
  withdraw(human, cmd.from);
  if (!ai || countsAsDefeated(ai)) return;
  const streaks = getSlice(world, streaksSlice);
  if (!cmd.accept) {
    streaks.delete(pairKey(ai.id, human.id));
    return;
  }
  ai.lord = human.id;
  for (const other of world.players) {
    withdraw(other, ai.id);
    streaks.delete(pairKey(ai.id, other.id));
  }
  standDown(world, ai.id);
}

/** A seat has left the match: whatever was offered to or by it is gone, and
 * so are the counts and the tribute owed. */
export function forgetSubmissions(world: World, seat: Owner): void {
  const streaks = getSlice(world, streaksSlice);
  const player = world.players[seat]!;
  for (const other of world.players) {
    withdraw(other, seat);
    streaks.delete(pairKey(seat, other.id));
    streaks.delete(pairKey(other.id, seat));
  }
  player.offers.length = 0;
  getSlice(world, tributeSlice).delete(seat);
}

/** On the last tick of a season, after its work is done. */
export function tickSubmission(world: World): void {
  if ((world.tick + 1) % SEASON_TICKS !== 0) return;
  judge(world);
  nextSeason(world);
}
