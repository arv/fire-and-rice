import {describe, expect, it} from 'vitest';
import {seconds} from '../sim/defs/time.ts';
import {CORPSE_TICKS} from '../sim/world.ts';
import {corpseSink, SINK_DEPTH, SINK_FROM, SINK_TICKS} from './corpseSink.ts';

describe('a body sinking into the ground', () => {
  it('lies where it fell through the fall and a while after', () => {
    expect(SINK_FROM).toBeGreaterThan(seconds(2));
    for (const t of [0, seconds(0.9), seconds(2), SINK_FROM]) {
      expect(corpseSink(t)).toBe(0);
    }
  });

  it('is all the way under before the sim lets it go', () => {
    expect(SINK_FROM + SINK_TICKS).toBeLessThan(CORPSE_TICKS);
    expect(corpseSink(SINK_FROM + SINK_TICKS)).toBe(SINK_DEPTH);
    expect(corpseSink(CORPSE_TICKS)).toBe(SINK_DEPTH);
    expect(corpseSink(CORPSE_TICKS + 200)).toBe(SINK_DEPTH);
  });

  it('goes down steadily, never back up', () => {
    let last = 0;
    for (let t = 0; t <= CORPSE_TICKS + 20; t += 0.5) {
      const now = corpseSink(t);
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  it('starts slowly rather than dropping away', () => {
    const tenth = corpseSink(SINK_FROM + SINK_TICKS / 10);
    expect(tenth).toBeGreaterThan(0);
    expect(tenth).toBeLessThan(SINK_DEPTH / 10);
  });

  it('goes deep enough to hide a horse on its side', () => {
    // In tiles: a horse lying down stands about a metre, a quarter tile.
    expect(SINK_DEPTH).toBeGreaterThan(0.3);
  });
});
