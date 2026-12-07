/**
 * A fisher on a jetty, as in the first game: one at work close by a built
 * fishery of its own walks out along the planks and fishes from near the
 * tip, and walks back the same way. The sim never hears of it. One working
 * farther off stands at the bank (fishingSpot.ts).
 */
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import type {Footprint} from '../sim/footprint.ts';
import type {Owner} from '../sim/ids/types.ts';
import {castFor} from './art/workClipsFields.ts';
import {WATER_SURFACE} from './heights.ts';
import {heading, JETTY_WIDTH, onJetty, type Jetty} from './jetty.ts';

/** A built fishery's jetty, as it is drawn. */
export interface Deck {
  owner: Owner;
  footprint: Footprint;
  jetty: Jetty;
}

export interface Place {
  x: number;
  y: number;
}

/** How near the middle of a hut a fisher works to use its jetty. */
const REACH = 2.2;
/** How far short of the tip it stands: its net is cast out past the end,
 * and hauled up before its toes. */
export const SHORT_OF_TIP = 0.1;
/** How far toward the land from the bank it steps on to the planks. */
const BEFORE_BANK = 0.2;
/** How near the step on is near enough to be stepping on. */
const AT_STEP = 0.05;

function boarding(j: Jetty): number {
  return Math.max(0, j.shore - BEFORE_BANK);
}

/** The jetty a fisher of `owner` at work at `at` fishes from: the nearest of
 * those near enough, or null. */
export function deckFor(
  decks: readonly Deck[],
  owner: Owner,
  at: Place,
): Deck | null {
  let best: Deck | null = null;
  let near = REACH;
  for (const deck of decks) {
    if (deck.owner !== owner) continue;
    const f = deck.footprint;
    const d = Math.hypot(at.x - f.x - f.side / 2, at.y - f.y - f.side / 2);
    if (d <= near) {
      best = deck;
      near = d;
    }
  }
  return best;
}

/** Where a fisher stands on a jetty, looking off the end of it, and the
 * cast it makes there: the one for water as far under its planks as the
 * water is. */
export function castingSpot(j: Jetty): Place & {heading: number; work: number} {
  const at = onJetty(j, j.length - SHORT_OF_TIP);
  const water = (WATER_SURFACE - j.level) * METRES_PER_TILE;
  return {x: at.x, y: at.z, heading: j.turn, work: castFor(water)};
}

/** Whether a place is out on a jetty's planks, past the step on. */
export function onDeck(j: Jetty, p: Place): boolean {
  const d = heading(j.turn);
  const along = (p.x - j.x) * d.x + (p.y - j.z) * d.z;
  const across = (p.x - j.x) * d.z - (p.y - j.z) * d.x;
  return (
    along > boarding(j) + AT_STEP * 0.6 &&
    along <= j.length + AT_STEP &&
    Math.abs(across) <= JETTY_WIDTH / 2
  );
}

/** Where to make for next, from `from` on the way to `goal`: on to the
 * planks and off them only at the landward end, never over their side. */
export function nextStep(j: Jetty, from: Place, goal: Place): Place {
  const going = onDeck(j, goal);
  if (onDeck(j, from) === going) return goal;
  const step = onJetty(j, boarding(j));
  const at = {x: step.x, y: step.z};
  const there = Math.hypot(from.x - at.x, from.y - at.y) < AT_STEP;
  return there ? goal : at;
}
