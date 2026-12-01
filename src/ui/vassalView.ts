/** What the interface says about offers of submission and vassals. Pure, so
 * that the words can be tested without a page. */
import type {PlayerSnap} from '../protocol/messages';
import {VASSAL_RICE_TRIBUTE} from '../sim/defs/prestige';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import {NO_ID} from '../sim/ids/types';
import type {Owner} from '../sim/ids/types';

/** How much of a vassal's rice its lord gets, as the screen says it. */
export const TRIBUTE_PERCENT = Math.round(VASSAL_RICE_TRIBUTE * 100);

/** What a seat is called. There are no player names, and the numbers are the
 * lobby's. */
export function seatLabel(seat: Owner, me: Owner): string {
  return seat === me ? 'You' : `Player ${seat + 1}`;
}

/** The computer seats waiting for this seat's answer. */
export function offersTo(players: readonly PlayerSnap[], me: Owner): Owner[] {
  return players.find(p => p.id === me)?.offers ?? [];
}

/** The line a new offer is announced with. */
export function offerNews(from: Owner, me: Owner): string {
  return `${seatLabel(from, me)} offers to become your vassal.`;
}

export interface Tie {
  vassal: Owner;
  lord: Owner;
}

/** Everybody's vassals, the watching seat's own first. */
export function ties(players: readonly PlayerSnap[], me: Owner): Tie[] {
  return players
    .filter(p => p.lord !== NO_ID)
    .map(p => ({vassal: p.id, lord: p.lord}))
    .sort((a, z) => Number(z.lord === me) - Number(a.lord === me));
}

export function isVassalOf(
  players: readonly PlayerSnap[],
  seat: Owner,
  lord: Owner,
): boolean {
  return players.some(p => p.id === seat && p.lord === lord);
}

/** Whether the seat is anybody's vassal. */
export function isVassal(players: readonly PlayerSnap[], seat: Owner): boolean {
  return players.some(p => p.id === seat && p.lord !== NO_ID);
}

/** Whose building or person this is, where it is not the watching seat's. */
export function otherOwnerWords(
  players: readonly PlayerSnap[],
  owner: Owner,
  me: Owner,
): string {
  if (isVassalOf(players, owner, me)) return 'Your vassal’s.';
  const other = players.find(p => p.id === owner);
  if (other && other.lord !== NO_ID) {
    return `A rival’s: ${seatLabel(other.lord, me)}’s vassal.`;
  }
  return other?.kind === PlayerKind.ai ? 'A computer rival’s.' : 'A rival’s.';
}
