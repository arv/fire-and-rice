/**
 * A harbour master on the pier. The harbour's design gives its master two
 * places: at the cargo in the yard, checking it against the tally, and
 * hailing a boat. The pier is laid by the game, wherever the sea is
 * (pier.ts), so the hailing is done from out on its planks, near the end,
 * looking out to sea. The way there is by the pier's landward end, as a
 * fisher's is along a jetty (jettyWalk.ts). The sim never hears of it.
 */
import type {Owner} from '../sim/ids/types.ts';
import {HARBOUR_WORKS} from './art/workClipsFields.ts';
import {onJetty} from './jetty.ts';
import type {Deck, Place} from './jettyWalk.ts';
import type {Pier} from './pier.ts';
import type {Post} from './postSpot.ts';

/** The motion of the harbour master's that is made out on the pier. */
export const HAILING = HARBOUR_WORKS.indexOf('hail');

/** How far short of the pier's end the master stands, in tiles: clear of
 * the arm across it, and of the boat's berth. */
const SHORT_OF_END = 0.75;
/** The least along the pier that is out on it, and so worth walking to. */
const LEAST_OUT = 0.5;

/** The pier of the harbour a post belongs to, if it has one. */
export function pierOf(piers: readonly Pier[], post: Post): Pier | null {
  const half = post.side / 2;
  for (const pier of piers) {
    const {x, z} = pier.line;
    // A pier starts inside its harbour's own square.
    if (
      Math.abs(x - post.x - half) <= half &&
      Math.abs(z - post.y - half) <= half
    ) {
      return pier;
    }
  }
  return null;
}

/** The pier's planks as a deck to walk on: stepped on to at their landward
 * end, where they lie on the yard. */
export function pierDeck(pier: Pier, post: Post, owner: Owner): Deck {
  return {
    owner,
    footprint: {x: post.x, y: post.y, side: post.side},
    // `shore` is where a jetty is stepped on to from the bank (jettyWalk.ts).
    jetty: {...pier.line, shore: 0},
  };
}

/** Where the master hails a boat from, looking out along the pier. */
export function hailingSpot(
  pier: Pier,
): Place & {heading: number; work: number} {
  const {line} = pier;
  const along = Math.max(LEAST_OUT, line.length - SHORT_OF_END);
  const at = onJetty(line, along);
  return {x: at.x, y: at.z, heading: line.turn, work: HAILING};
}
