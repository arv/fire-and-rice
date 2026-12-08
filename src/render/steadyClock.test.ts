/** Somebody walking at one pace is drawn at one pace. */
import {describe, expect, it} from 'vitest';
import {SteadyClock} from './steadyClock.ts';

const INTERVAL = 50;

/**
 * Frames at `hz`, a little uneven by `jitter` ms, and publishes every
 * `INTERVAL`, each seen at the first frame after it; of somebody walking a
 * tile a publish, where it is drawn at each frame from `share`.
 */
function walk(
  hz: number,
  share: (now: number, seq: number, seen: number) => number,
  jitter = 0,
  seconds = 6,
): number[] {
  const frame = 1000 / hz;
  let seq = 0;
  let seen = 0;
  let seed = 7;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const drawn: number[] = [];
  for (let i = 1; i * frame < seconds * 1000; i++) {
    const now = i * frame + (random() - 0.5) * jitter;
    const newest = Math.floor(now / INTERVAL);
    if (newest !== seq) {
      seq = newest;
      seen = now;
    }
    // From the publish before the newest to the newest: a tile.
    drawn.push(seq - 1 + share(now, seq, seen));
  }
  return drawn;
}

/** The steps from frame to frame, after the first second. */
function steps(drawn: number[], hz: number): number[] {
  const out: number[] = [];
  for (let i = hz + 1; i < drawn.length; i++)
    out.push(drawn[i]! - drawn[i - 1]!);
  return out;
}

/** How far the longest and shortest step are from the mean, as a share. */
function unevenness(of: number[]): number {
  const mean = of.reduce((a, b) => a + b, 0) / of.length;
  return Math.max(...of.map(s => Math.abs(s - mean))) / mean;
}

describe('a steady clock', () => {
  it.each([60, 120, 144])('draws even steps at %d frames a second', hz => {
    const clock = new SteadyClock(INTERVAL);
    const drawn = walk(hz, (now, seq, seen) => clock.at(now, seq, seen));
    expect(unevenness(steps(drawn, hz))).toBeLessThan(0.05);
  });

  it('draws even steps when the frames come unevenly', () => {
    const clock = new SteadyClock(INTERVAL);
    const drawn = walk(60, (now, seq, seen) => clock.at(now, seq, seen), 3);
    // A frame 3 ms late is that much longer a step.
    expect(unevenness(steps(drawn, 60))).toBeLessThan(0.3);
  });

  it('keeps up with the publishes', () => {
    const clock = new SteadyClock(INTERVAL);
    const drawn = walk(60, (now, seq, seen) => clock.at(now, seq, seen));
    // A tile a publish, twenty a second, one publish behind or so.
    const behind = 6 * 20 - drawn.at(-1)!;
    expect(behind).toBeGreaterThan(0.5);
    expect(behind).toBeLessThan(2);
  });

  it('stops at the newest when no more come', () => {
    const clock = new SteadyClock(INTERVAL);
    for (let now = 0; now <= 1000; now += 1000 / 60) {
      clock.at(
        now,
        Math.floor(now / INTERVAL),
        Math.floor(now / INTERVAL) * INTERVAL,
      );
    }
    // Paused at the twentieth: a second on, it is drawn there, not past.
    expect(clock.at(2000, 20, 1000)).toBe(1);
  });

  it('goes straight back after a stop', () => {
    const clock = new SteadyClock(INTERVAL);
    clock.at(0, 1, 0);
    // Two seconds with no frame, as on a hidden page.
    expect(clock.at(2000, 41, 2000)).toBeCloseTo(0, 5);
    expect(clock.at(2025, 41, 2000)).toBeCloseTo(0.5, 1);
  });

  it('is what the share from when each publish was seen is not', () => {
    // As it was: the share of an interval since the newest was seen.
    const seen = (now: number, _: number, at: number): number =>
      Math.min(1, (now - at) / INTERVAL);
    expect(unevenness(steps(walk(144, seen), 144))).toBeGreaterThan(0.5);
    expect(unevenness(steps(walk(60, seen, 3), 60))).toBeGreaterThan(0.5);
  });
});
