/** What the interface says about the end of a match and the prestige
 * countdown. Pure, so that the words can be tested without a page. */
import type {OutcomeSnap, PlayerSnap} from '../protocol/messages';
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

/** What to tell the player as a countdown starts. */
export function countdownNews(leader: Owner, me: Owner): string {
  return leader === me
    ? `You have ${GOAL} prestige. Keep the lead and a castle until the countdown ends to win.`
    : `${seatLabel(leader, me)} has ${GOAL} prestige and wins when the countdown ends, unless stopped.`;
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
    ? 'Your prestige countdown is broken.'
    : `The countdown of ${seatLabel(was, me)} is broken.`;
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

function fate(p: PlayerSnap, winner: Owner, me: Owner): string {
  if (p.id === winner) return 'Winner';
  if (!p.alive) {
    const how = p.surrendered ? 'Surrendered' : 'Eliminated';
    return `${how} at ${clock(p.fallenTick)}`;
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

function reasonOver(
  outcome: OutcomeSnap,
  me: PlayerSnap,
  checklist: boolean,
): string {
  const {winner} = outcome;
  if (checklist && winner === me.id && outcome.countdownBy !== winner) {
    return 'Every objective is met.';
  }
  if (checklist && winner === NO_ID && !me.alive) return howLost(me);
  if (winner === NO_ID) {
    return me.surrendered ? 'You surrendered.' : 'Nobody is left standing.';
  }
  const byPrestige = outcome.countdownBy === winner;
  if (winner === me.id) {
    return byPrestige
      ? 'You kept the lead to the end of the countdown. The shogunate is yours.'
      : 'Every rival is beaten.';
  }
  if (!me.alive) return howLost(me);
  const name = seatLabel(winner, me.id);
  return byPrestige
    ? `${name} kept the lead to the end of the countdown and takes the shogunate.`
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
): EndView | null {
  const mine = players.find(p => p.id === me);
  if (!outcome || !mine) return null;
  const over = outcome.state === Match.over;
  if (!over && mine.alive) return null;
  const winner = over ? outcome.winner : NO_ID;
  const rows = players.map(p => ({
    seat: p.id,
    name: seatLabel(p.id, me),
    fate: fate(p, winner, me),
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
    reason: reasonOver(outcome, mine, checklist),
    length: clock(tick),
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
