import {describe, expect, it} from 'vitest';
import {METRES_PER_TILE} from '../../tools/art/recipes/types.ts';
import {FISHER_WORKS} from './art/workClipsFields.ts';
import {WATER_SURFACE} from './heights.ts';
import {onJetty, OVER_WATER, type Jetty} from './jetty.ts';
import {
  castingSpot,
  deckFor,
  nextStep,
  onDeck,
  type Deck,
  type Place,
} from './jettyWalk.ts';

// Aslant, as at a corner.
const JETTY: Jetty = {
  turn: Math.PI / 4,
  x: 4.5,
  z: 4.5,
  length: 1.8,
  shore: 1.2,
  level: 0.1,
  stage: {x: 4.4, z: 4.4},
};
const DECK: Deck = {
  owner: 0,
  footprint: {x: 4, y: 4, side: 1},
  jetty: JETTY,
};

/** Walk from `from` towards `goal` as the view does, noting each place. */
function walk(from: Place, goal: Place): Place[] {
  const way = [from];
  let at = from;
  for (let i = 0; i < 400; i++) {
    const next = nextStep(JETTY, at, goal);
    const gap = Math.hypot(next.x - at.x, next.y - at.y);
    if (gap < 1e-6) break;
    const share = Math.min(1, 0.02 / gap);
    at = {
      x: at.x + (next.x - at.x) * share,
      y: at.y + (next.y - at.y) * share,
    };
    way.push(at);
  }
  return way;
}

describe('a fisher and a jetty', () => {
  it('uses the jetty of a hut of its own near by', () => {
    expect(deckFor([DECK], 0, {x: 5.5, y: 3.5})).toBe(DECK);
    expect(deckFor([DECK], 1, {x: 5.5, y: 3.5})).toBeNull();
    expect(deckFor([DECK], 0, {x: 8.5, y: 4.5})).toBeNull();
  });

  it('does not use a jetty too high over the water to cast a net from', () => {
    // The planks of a hut under a hill, two metres over the water.
    const high = (deck: Deck): Deck => ({
      ...deck,
      jetty: {...deck.jetty, level: WATER_SURFACE + 0.5},
    });
    const at = {x: 5.5, y: 3.5};
    expect(deckFor([high(DECK)], 0, at)).toBeNull();
    // It goes to a hut farther off that it can cast from.
    const farther = {...DECK, footprint: {x: 5, y: 2, side: 1}};
    expect(deckFor([high(DECK), farther], 0, at)).toBe(farther);
    // As high as the highest cast is made for, in metres, is not too high.
    const reached = {
      ...DECK,
      jetty: {...JETTY, level: WATER_SURFACE + 1.05 / METRES_PER_TILE},
    };
    expect(deckFor([reached], 0, at)).toBe(reached);
  });

  it('stands on the planks near the tip', () => {
    expect(onDeck(JETTY, castingSpot(JETTY))).toBe(true);
  });

  it('casts as for water as far under its planks as the water is', () => {
    const cast = (over: number): string | undefined =>
      FISHER_WORKS[castingSpot({...JETTY, level: WATER_SURFACE + over}).work];
    // The least the fit keeps planks over the water, and over a bank that
    // stands a metre out of it.
    expect(cast(OVER_WATER)).toBe('cast');
    expect(cast(0.25)).toBe('castHigh');
  });

  it.each([
    ['one side', {x: 5.5, y: 4.5}],
    ['the other', {x: 4.5, y: 5.5}],
    ['behind', {x: 3.5, y: 3.5}],
  ])('gets out from %s and back by the landward end', (_, home) => {
    const spot = castingSpot(JETTY);
    for (const [from, to] of [
      [home, spot],
      [spot, home],
    ] as const) {
      const way = walk(from, to);
      const end = way.at(-1)!;
      expect(Math.hypot(end.x - to.x, end.y - to.y)).toBeLessThan(0.03);
      // Where it steps on or off is by the landward end of the planks.
      const step = onJetty(JETTY, JETTY.shore - 0.2);
      for (let i = 1; i < way.length; i++) {
        if (onDeck(JETTY, way[i]!) === onDeck(JETTY, way[i - 1]!)) continue;
        expect(Math.hypot(way[i]!.x - step.x, way[i]!.y - step.z)).toBeLessThan(
          0.12,
        );
      }
    }
  });
});
