import type {OutcomeSnap} from '../protocol/messages';
import {PRESTIGE_PER_CEREMONY} from '../sim/defs/prestige';
import {WINTER_WORK_SPEED} from '../sim/defs/seasons';
import type {GameEvent} from '../sim/events';
import * as EventKind from '../sim/ids/eventKindEnum.ts';
import type {Owner} from '../sim/ids/types';
import {TIER_NAMES} from '../ui/buildLock';
import {countdownNews, timeLimitOf} from '../ui/endView';
import {seatLabel} from '../ui/vassalView';

/** What each season's first day is news of, in season order. */
const SEASON_NEWS = [
  'Spring: farmers plant the paddies.',
  'Summer: rice grows. Typhoons can strike.',
  'Autumn: the harvest begins.',
  `Winter: carriers and construction at ${Math.round(WINTER_WORK_SPEED * 100)}% speed.`,
];

function ceremonyNews(rank: number): string {
  const earned = `Tea ceremony: +${PRESTIGE_PER_CEREMONY} prestige`;
  return rank > 0
    ? `${earned}, and a samurai rose to rank ${rank}.`
    : `${earned}.`;
}

/** The passing notice an event is worth to the seat `me`, if any. What it
 * has to act on is a card instead (ui/alertView.ts). */
export function noticeOf(
  event: GameEvent,
  me: Owner,
  outcome: OutcomeSnap | null,
): string | null {
  switch (event.kind) {
    case EventKind.prestigeCountdown:
      return countdownNews(
        event.leader,
        me,
        event.endTick,
        timeLimitOf(outcome),
      );
    case EventKind.playerDefeated:
      return event.loser === me
        ? null
        : `${seatLabel(event.loser, me)} is out of the match.`;
    case EventKind.tierUnlocked:
      return `Tier ${'I'.repeat(event.tier)}: ${TIER_NAMES[event.tier]} unlocked`;
    case EventKind.teaCeremony:
      return ceremonyNews(event.rank);
    case EventKind.seasonChanged:
      return SEASON_NEWS[event.season]!;
    default:
      return null;
  }
}
