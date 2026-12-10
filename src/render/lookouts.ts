/**
 * Where those at a watchtower's bows are drawn. The sim keeps them inside
 * the tower and publishes them at its middle, flagged aloft
 * (protocol/snapshot.ts); the view stands each at one of the places its
 * design marks on the deck (`lookouts` in tools/art/designs/buildings).
 */
import type {WorkMark} from './postSpot.ts';

/** One place on a deck, in tiles: where it is, the height of the boards, and
 * the way it faces with nothing to shoot at. */
export interface Lookout {
  x: number;
  y: number;
  floor: number;
  heading: number;
}

/** A tower's deck: its places, and the ladder up to them, foot and top,
 * where a climber stands facing it. */
export interface TowerDeck {
  places: readonly Lookout[];
  ladder: readonly [Lookout, Lookout] | null;
}

/** The decks by their tower's middle. */
export type Lookouts = Map<number, TowerDeck>;

/** A tower's middle as one number. */
export const deckKey = (x: number, y: number): number =>
  Math.round(y) * 65536 + Math.round(x);

/** A built tower's places, its footprint's corner and side given, with its
 * model's floor and turn as the buildings are drawn. */
export function addLookouts(
  lookouts: Lookouts,
  tower: {x: number; y: number; side: number; floor: number; turn: number},
  marks: readonly WorkMark[],
  ladder?: readonly [WorkMark, WorkMark] | null,
): void {
  const c = Math.cos(tower.turn);
  const n = Math.sin(tower.turn);
  const half = tower.side / 2;
  const place = (mark: WorkMark): Lookout => ({
    x: tower.x + half + mark.x * c + mark.z * n,
    y: tower.y + half + mark.z * c - mark.x * n,
    floor: tower.floor + mark.y,
    heading: mark.heading + tower.turn,
  });
  lookouts.set(deckKey(tower.x + half, tower.y + half), {
    places: marks.map(place),
    ladder: ladder ? [place(ladder[0]), place(ladder[1])] : null,
  });
}

/** The deck of the tower whose middle is (x, y). */
export function lookoutsAt(
  lookouts: Lookouts,
  x: number,
  y: number,
): TowerDeck | undefined {
  return lookouts.get(deckKey(x, y));
}
