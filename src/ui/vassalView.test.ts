import {describe, expect, it} from 'vitest';
import type {PlayerSnap} from '../protocol/messages';
import {snapPlayers} from '../protocol/snapshot';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import {bareWorld} from '../sim/testUtils';
import {
  isVassalOf,
  offerNews,
  offersTo,
  otherOwnerWords,
  seatLabel,
  ties,
} from './vassalView';

/** Seat 0 is a human offered seat 3; seat 1 serves seat 0 and seat 2
 * serves seat 3. */
function table(): PlayerSnap[] {
  const world = bareWorld(4);
  for (const id of [1, 2, 3]) world.players[id]!.kind = PlayerKind.ai;
  world.players[0]!.offers = [3];
  world.players[1]!.lord = 0;
  world.players[2]!.lord = 3;
  return snapPlayers(world);
}

describe('submission words', () => {
  it('names seats by their number, and yourself as you', () => {
    expect(seatLabel(0, 0)).toBe('You');
    expect(seatLabel(2, 0)).toBe('Player 3');
    expect(offerNews(3, 0)).toBe('Player 4 offers to become your vassal.');
  });

  it('shows a seat its own offers', () => {
    expect(offersTo(table(), 0)).toEqual([3]);
    expect(offersTo(table(), 3)).toEqual([]);
    expect(offersTo([], 0)).toEqual([]);
  });

  it('lists every vassal, the watching seat’s first', () => {
    expect(ties(table(), 3)).toEqual([
      {vassal: 2, lord: 3},
      {vassal: 1, lord: 0},
    ]);
    expect(ties(table(), 0)[0]).toEqual({vassal: 1, lord: 0});
    expect(isVassalOf(table(), 1, 0)).toBe(true);
    expect(isVassalOf(table(), 2, 0)).toBe(false);
    expect(isVassalOf(table(), 0, 1)).toBe(false);
  });

  it('says whose a rival’s building is', () => {
    expect(otherOwnerWords(table(), 1, 0)).toBe('Your vassal’s.');
    expect(otherOwnerWords(table(), 2, 0)).toBe(
      'A rival’s: Player 4’s vassal.',
    );
    expect(otherOwnerWords(table(), 3, 0)).toBe('A computer rival’s.');
    expect(otherOwnerWords(table(), 0, 1)).toBe('A rival’s.');
  });
});
