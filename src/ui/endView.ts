/** What the interface says about the end of a match and the prestige
 * countdown. Pure, so that the words can be tested without a page. */
import type {OutcomeSnap, PlayerSnap} from '../protocol/messages';
import type {MissionFail} from '../sim/defs/missions';
import {PRESTIGE_GOAL} from '../sim/defs/prestige';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import * as Match from '../sim/ids/matchStateEnum.ts';
import {NO_ID} from '../sim/ids/types';
import type {Owner} from '../sim/ids/types';
import {seatLabel} from './vassalView';

const GOAL = PRESTIGE_GOAL.toLocaleString('en-US');

/** Match time as a clock reads it: 7:05, or 1:02:09. */
export function clock(ticks: number): string {
  const all = Math.max(0, Math.floor(ticks / TICKS_PER_SECOND));
  const two = (n: number): string => String(n).padStart(2, '0');
  const hours = Math.floor(all / 3600);
  const minutes = Math.floor(all / 60) % 60;
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(all % 60)}`
    : `${minutes}:${two(all % 60)}`;
}

/** The running countdown in a line, or null. */
export function countdownLine(
  outcome: OutcomeSnap | null,
  me: Owner,
  tick: number,
): string | null {
  if (!outcome || outcome.state === Match.over) return null;
  const {countdownBy, countdownEnd} = outcome;
  if (countdownBy === NO_ID) return null;
  // Rounded up: it reads 0:00 only once the time is gone.
  const left = clock(countdownEnd - tick + TICKS_PER_SECOND - 1);
  return countdownBy === me
    ? `You win by prestige in ${left}`
    : `${seatLabel(countdownBy, me)} wins by prestige in ${left}`;
}

/** The match's time limit as a tick, or -1 for none. An outcome from a
 * build without time limits has no such field: none. */
export function timeLimitOf(outcome: OutcomeSnap | null): number {
  const deadline = outcome?.deadline;
  return typeof deadline === 'number' && deadline >= 0 ? deadline : NO_ID;
}

/** The time limit in a line, or null: none while a countdown runs that
 * will end before it. */
export function deadlineLine(
  outcome: OutcomeSnap | null,
  tick: number,
): string | null {
  if (!outcome || outcome.state === Match.over) return null;
  const {countdownBy, countdownEnd} = outcome;
  const deadline = timeLimitOf(outcome);
  if (deadline === NO_ID) return null;
  if (countdownBy !== NO_ID && countdownEnd <= deadline) return null;
  const left = clock(deadline - tick + TICKS_PER_SECOND - 1);
  return `Most prestige wins in ${left}`;
}

/** What to tell the player as a countdown starts. `endTick` is when it
 * ends, and `deadline` the match's time limit (-1 for none): a countdown
 * that ends after the time limit never decides the match. */
export function countdownNews(
  leader: Owner,
  me: Owner,
  endTick = NO_ID,
  deadline = NO_ID,
): string {
  if (deadline !== NO_ID && endTick > deadline) {
    return leader === me
      ? `You reached ${GOAL} prestige. Time runs out first: keep the most prestige until then to win.`
      : `${seatLabel(leader, me)} reached ${GOAL} prestige. Time runs out first: the most prestige then wins.`;
  }
  return leader === me
    ? `You reached ${GOAL} prestige. Keep the lead and a castle until the countdown ends to win.`
    : `${seatLabel(leader, me)} reached ${GOAL} prestige. They win if they still lead and hold a castle when the countdown ends.`;
}

/** What to tell the player when a countdown has come to nothing between two
 * frames, or null. */
export function lapseNews(
  before: OutcomeSnap | null,
  after: OutcomeSnap,
  me: Owner,
): string | null {
  if (!before || after.state === Match.over) return null;
  const was = before.countdownBy;
  if (was === NO_ID || after.countdownBy === was) return null;
  return was === me
    ? 'Your prestige countdown stopped.'
    : `${seatLabel(was, me)}’s prestige countdown stopped.`;
}

export interface EndRow {
  seat: Owner;
  name: string;
  fate: string;
  prestige: number;
}

export interface EndView {
  /** `fallen`: the watching seat is out while the others fight on. */
  stage: 'fallen' | 'over';
  title: 'Victory' | 'Defeat' | 'No winner';
  reason: string;
  /** How long the match ran; null while it still runs. */
  length: string | null;
  rows: EndRow[];
}

/** What a mission adds to how its end is told. */
export interface MissionEnd {
  /** The tick the mission opened at: its clock is counted from there. */
  since?: number;
  /** The seats' names in its story, by seat. */
  names?: readonly (string | undefined)[];
  /** What it says of how it is lost with the player still standing. */
  lostBy?: string;
}

/**
 * What a mission says of how it was lost, from its losing rules. A seat that
 * was to be spared and has fallen is the one rule the screen can see
 * holding, and then it alone is named; otherwise every rule is.
 */
export function lostByRule(
  fails: readonly MissionFail[] | undefined,
  players: readonly PlayerSnap[],
): string | undefined {
  if (!fails?.length) return undefined;
  const sparing = (f: MissionFail): number =>
    f.rule.kind === 'seatFell' ? f.rule.seat : NO_ID;
  const fell = fails.filter(f => players[sparing(f)]?.alive === false);
  const said = fell.length > 0 ? fell : fails.filter(f => sparing(f) === NO_ID);
  return (said.length > 0 ? said : fails).map(f => f.label).join('; ');
}

function fate(p: PlayerSnap, winner: Owner, me: Owner, since: number): string {
  if (p.id === winner) return 'Winner';
  if (!p.alive) {
    const how = p.surrendered ? 'Surrendered' : 'Eliminated';
    return `${how} at ${clock(p.fallenTick - since)}`;
  }
  if (p.lord !== NO_ID) {
    return p.lord === me ? 'Your vassal' : `Vassal of ${seatLabel(p.lord, me)}`;
  }
  return 'Still standing';
}

function howLost(me: PlayerSnap): string {
  return me.surrendered
    ? 'You surrendered.'
    : 'You lost your last headquarters and castle.';
}

/** How the time limit decided the match. */
function deadlineReason(winner: Owner, me: PlayerSnap): string {
  if (winner === NO_ID) {
    return 'Time ran out with the lead shared, in prestige and in arms.';
  }
  if (winner === me.id) return 'Time ran out with you in the lead.';
  if (!me.alive) return howLost(me);
  return `Time ran out with ${seatLabel(winner, me.id)} in the lead.`;
}

function reasonOver(
  outcome: OutcomeSnap,
  me: PlayerSnap,
  checklist: boolean,
  lostBy: string | undefined,
): string {
  const {winner} = outcome;
  if (checklist && winner === me.id && outcome.countdownBy !== winner) {
    return 'Every objective is met.';
  }
  if (checklist && winner === NO_ID && !me.alive) return howLost(me);
  // Lost by the mission's own rule, with the seat still standing.
  if (checklist && winner === NO_ID && lostBy) return `${lostBy}.`;
  if (outcome.byDeadline) return deadlineReason(winner, me);
  if (winner === NO_ID) {
    return me.surrendered ? 'You surrendered.' : 'Nobody is left standing.';
  }
  const byPrestige = outcome.countdownBy === winner;
  if (winner === me.id) {
    return byPrestige
      ? 'You kept the prestige lead to the end of the countdown.'
      : 'Every rival is beaten.';
  }
  if (!me.alive) return howLost(me);
  const name = seatLabel(winner, me.id);
  return byPrestige
    ? `${name} kept the prestige lead to the end of the countdown.`
    : `${name} is the last one standing.`;
}

/** What the end screen says, or null while the watching seat is still
 * playing. */
export function endView(
  outcome: OutcomeSnap | null,
  players: readonly PlayerSnap[],
  me: Owner,
  tick: number,
  /** The match is a mission with a checklist, which is how it is won. */
  checklist = false,
  mission: MissionEnd = {},
): EndView | null {
  const since = mission.since ?? 0;
  const mine = players.find(p => p.id === me);
  if (!outcome || !mine) return null;
  const over = outcome.state === Match.over;
  if (!over && mine.alive) return null;
  const winner = over ? outcome.winner : NO_ID;
  const rows = players.map(p => ({
    seat: p.id,
    name: (p.id !== me && mission.names?.[p.id]) || seatLabel(p.id, me),
    fate: fate(p, winner, me, since),
    prestige: p.prestige,
  }));
  if (!over) {
    return {
      stage: 'fallen',
      title: 'Defeat',
      reason: `${howLost(mine)} The match goes on without you.`,
      length: null,
      rows,
    };
  }
  return {
    stage: 'over',
    // A mission is lost, even when no one else has won it.
    title:
      winner === me
        ? 'Victory'
        : winner === NO_ID && !checklist
          ? 'No winner'
          : 'Defeat',
    reason: reasonOver(outcome, mine, checklist, mission.lostBy),
    length: clock(tick - since),
    rows,
  };
}

/** Whether the watching seat can still give orders. */
export function stillPlaying(
  outcome: OutcomeSnap | null,
  players: readonly PlayerSnap[],
  me: Owner,
): boolean {
  if (outcome?.state === Match.over) return false;
  return players.find(p => p.id === me)?.alive !== false;
}
