/**
 * Where between the two newest publishes of the units to draw them.
 *
 * Publishes come every `PUBLISH_INTERVAL_MS`, but the page sees each only at
 * its next frame, some part of a frame late, and that part changes from one
 * publish to the next. Reckoned from when each was seen, the share of the
 * way from one to the next jumps at every publish, and somebody walking at
 * one pace is drawn taking one long step and two short ones, over and over.
 * Here the share runs on a clock of its own: it goes on at the frames' pace
 * and is drawn gently towards where the publishes say it should be, one
 * interval behind the newest, so that every frame covers as much of the way
 * as the time it stands for.
 */
import {PUBLISH_INTERVAL_MS} from '../protocol/sabLayout.ts';

/** Seconds over which the clock is drawn back to the publishes: long enough
 * to even out when each is seen, short enough to follow a slower machine. */
const SETTLE = 0.4;

/** The share of an interval it may be drawn past either publish. */
const BEYOND = 0.25;

export class SteadyClock {
  /** In milliseconds, on the publishes' clock: publish `n` stands at
   * `n * interval`. NaN until the first frame. */
  #shown = Number.NaN;
  #last = 0;
  readonly #interval: number;

  constructor(interval = PUBLISH_INTERVAL_MS) {
    this.#interval = interval;
  }

  /**
   * The share of the way from the publish before `seq` to `seq` itself to
   * draw at `now`: 0..1, or a little past either. `seen` is `now` as `seq` was first seen.
   */
  at(now: number, seq: number, seen: number): number {
    const interval = this.#interval;
    // One interval behind the newest, as long after it as it was seen ago.
    const wanted = (seq - 1) * interval + (now - seen);
    const off = wanted - this.#shown;
    if (!(Math.abs(off) <= 2 * interval)) {
      // The first frame, or back after a stop (a hidden page, a pause):
      // straight there.
      this.#shown = wanted;
    } else {
      const dt = Math.max(0, now - this.#last);
      this.#shown += dt;
      this.#shown +=
        (wanted - this.#shown) * (1 - Math.exp(-dt / 1000 / SETTLE));
    }
    this.#last = now;
    // A publish is seen up to a frame late, so the clock is up to a frame
    // either side of the two it is between: carried on along the way
    // between them, not stopped at either, which would be a stumble.
    // None has come for longer than one is late (a pause): no further.
    const share = (this.#shown - (seq - 1) * interval) / interval;
    const most = now - seen > (1 + BEYOND) * interval ? 1 : 1 + BEYOND;
    return Math.min(most, Math.max(-BEYOND, share));
  }
}
