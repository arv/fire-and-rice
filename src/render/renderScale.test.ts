import {describe, expect, it} from 'vitest';
import {MIN_RATIO, RenderScale} from './renderScale';

const REFRESH = 1000 / 60;

/** A screen, a load and a clock: feeds the controller what a view would. */
class Rig {
  now = 0;
  scale: RenderScale;
  changes: {at: number; ratio: number}[] = [];

  constructor(full = 2) {
    this.scale = new RenderScale(full);
  }

  /** `seconds` of play where every `every`th frame takes `slow` refreshes. */
  play(seconds: number, every = 0, slow = 2): void {
    const end = this.now + seconds * 1000;
    let n = 0;
    while (this.now < end) {
      const refreshes = every > 0 && ++n % every === 0 ? slow : 1;
      this.now += refreshes * REFRESH;
      const next = this.scale.drawn(this.now);
      if (next !== null) this.changes.push({at: this.now, ratio: next});
    }
  }
}

describe('RenderScale', () => {
  it('starts at the full ratio', () => {
    expect(new RenderScale(2).ratio).toBe(2);
  });

  it('steps through fractions of the screen ratio and stops at the floor', () => {
    const rig = new Rig(2);
    rig.play(120, 1, 2); // every frame two refreshes late
    expect(rig.changes.map(c => c.ratio)).toEqual([1.5, 1.25, 1]);
    expect(rig.scale.ratio).toBe(1);
  });

  it('never goes below the floor on a plain screen', () => {
    const rig = new Rig(1);
    rig.play(120, 1, 2);
    expect(rig.scale.ratio).toBeGreaterThanOrEqual(MIN_RATIO);
    expect(rig.scale.ratio).toBe(0.75);
  });

  it('does nothing on a screen with no steps to take', () => {
    const rig = new Rig(0.75);
    expect(rig.scale.adjustable).toBe(false);
    rig.play(60, 1, 3);
    expect(rig.changes).toEqual([]);
  });

  it('leaves a steady sixty alone', () => {
    const rig = new Rig();
    rig.play(120);
    expect(rig.changes).toEqual([]);
  });

  it('is not moved by a hitch now and then', () => {
    const rig = new Rig();
    rig.play(120, 90, 4); // one frame in ninety takes four refreshes
    expect(rig.changes).toEqual([]);
  });

  it('is not moved by a few long frames, as a busy processor makes', () => {
    const rig = new Rig();
    rig.play(120, 30, 2); // 1 lost refresh in 31
    expect(rig.changes).toEqual([]);
  });

  it('steps down when about every fourth frame is late', () => {
    const rig = new Rig();
    rig.play(30, 4, 2);
    expect(rig.changes[0]?.ratio).toBe(1.5);
  });

  it('ignores the first seconds, where the shaders compile', () => {
    const rig = new Rig();
    rig.play(3.5, 1, 4);
    expect(rig.changes).toEqual([]);
  });

  it('does not read a page that was away as a slow frame', () => {
    const rig = new Rig();
    rig.play(10);
    rig.now += 30_000;
    rig.play(20);
    expect(rig.changes).toEqual([]);
  });

  it('comes back up after a long quiet, one step at a time', () => {
    const rig = new Rig();
    rig.play(30, 1, 2);
    expect(rig.scale.ratio).toBe(1);
    rig.play(120);
    expect(rig.scale.ratio).toBe(2);
    expect(rig.changes.slice(3).map(c => c.ratio)).toEqual([1.25, 1.5, 2]);
  });

  it('waits twice as long after a step up fails', () => {
    const rig = new Rig();
    rig.play(20, 1, 2); // down to the floor
    /** Quiet seconds until the next change. */
    const quietUntilChange = (): number => {
      const before = rig.changes.length;
      const start = rig.now;
      for (let s = 0; s < 400 && rig.changes.length === before; s++) {
        rig.play(1);
      }
      return (rig.now - start) / 1000;
    };
    const firstHold = quietUntilChange(); // a step up
    rig.play(12, 1, 2); // the higher ratio fails: a step down
    const secondHold = quietUntilChange();
    expect(firstHold).toBeGreaterThanOrEqual(10);
    expect(secondHold).toBeGreaterThanOrEqual(firstHold + 8);
  });

  it('steps down on a steady fifty', () => {
    const scale = new RenderScale(2);
    const changes: number[] = [];
    for (let now = 0; now < 30_000; now += 20) {
      const next = scale.drawn(now);
      if (next !== null) changes.push(next);
    }
    expect(changes[0]).toBe(1.5);
  });

  it('does not count time away toward the quiet needed to step up', () => {
    const rig = new Rig();
    rig.play(20, 1, 2); // down to the floor
    const downs = rig.changes.length;
    rig.play(8); // most of the first hold, quiet
    rig.now += 60_000; // the page is away
    rig.play(3);
    expect(rig.changes.length).toBe(downs);
  });

  it('leaves sixty alone on a 120 Hz screen', () => {
    const scale = new RenderScale(2);
    for (let now = 0; now < 30_000; now += 1000 / 60) {
      expect(scale.drawn(now)).toBeNull();
    }
  });

  it('steps down on a 120 Hz screen drawing thirty', () => {
    const scale = new RenderScale(2);
    const changes: number[] = [];
    for (let now = 0; now < 30_000; now += 1000 / 30) {
      const next = scale.drawn(now);
      if (next !== null) changes.push(next);
    }
    expect(changes[0]).toBe(1.5);
  });
});
