import {describe, expect, it} from 'vitest';
import {frameLoop, type FrameHost} from './frameLoop.ts';

/** Frames run by hand, at a millisecond each. */
function host() {
  let waiting: (() => void) | null = null;
  let handle = 0;
  let clock = 0;
  const told: unknown[] = [];
  const page: FrameHost = {
    request: run => {
      waiting = run;
      return ++handle;
    },
    cancel: h => {
      if (h === handle) waiting = null;
    },
    now: () => clock,
    report: error => told.push(error),
  };
  const frame = (): boolean => {
    const run = waiting;
    if (!run) return false;
    waiting = null;
    clock++;
    run();
    return true;
  };
  return {page, frame, told};
}

describe('frameLoop', () => {
  it('goes on after a step throws, with the steps after it', () => {
    const {page, frame, told} = host();
    const ran: number[] = [];
    frameLoop(
      [
        () => {
          throw new Error('no baked clip');
        },
        now => ran.push(now),
      ],
      page,
    );
    for (let i = 0; i < 3; i++) expect(frame()).toBe(true);
    expect(ran).toEqual([1, 2, 3]);
    expect(told).toHaveLength(1);
  });

  it('tells each different failure once, and only so many', () => {
    const {page, frame, told} = host();
    let n = 0;
    frameLoop(
      [
        () => {
          throw new Error(`unit ${n++}`);
        },
      ],
      page,
    );
    for (let i = 0; i < 100; i++) frame();
    expect(told.length).toBeGreaterThan(1);
    expect(told.length).toBeLessThan(100);
  });

  it('stops, even when stopped from inside a frame', () => {
    const {page, frame} = host();
    let stop = (): void => {};
    let ran = 0;
    stop = frameLoop([() => (++ran === 2 ? stop() : undefined)], page);
    while (frame());
    expect(ran).toBe(2);
  });
});
