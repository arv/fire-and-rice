import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  BarRepeat,
  barStep,
  type BarBox,
  delayMs,
  type FrameClock,
  Interest,
  interestInvoker,
  pressScrollbar,
  repeatPress,
  type ScrollBox,
  type ScrollStyle,
  scrollbarHit,
  scrollerFor,
  trackStep,
  wheelPixels,
} from './lockedDefaults.ts';

/**
 * Headless, like mouseCapture.test.ts. These tests check the rules: which
 * scroller a wheel picks, which element shows a tooltip, and when the
 * tooltip comes and goes. Each one fails if the rule is wrong.
 * tools/ui/lockedPointer.mjs drives the same code in the running game
 * with a real lock.
 */

describe('delayMs', () => {
  it('reads both units computed style writes', () => {
    expect(delayMs('0.4s')).toBe(400);
    expect(delayMs('400ms')).toBe(400);
    expect(delayMs('0s')).toBe(0);
  });

  it('falls back to the initial value for anything else', () => {
    // 'normal', or an engine that leaves the property unset.
    expect(delayMs('normal')).toBe(500);
    expect(delayMs('')).toBe(500);
    expect(delayMs('-1s')).toBe(500);
  });
});

describe('wheelPixels', () => {
  it('turns lines and pages into pixels', () => {
    expect(wheelPixels(120, 0, 300)).toBe(120);
    expect(wheelPixels(3, 1, 300)).toBe(120);
    expect(wheelPixels(1, 2, 300)).toBe(300);
  });
});

interface Box extends ScrollBox {
  name: string;
  overflow: string;
  overscroll: string;
}

function box(name: string, over: Partial<Box> = {}): Box {
  return {
    name,
    overflow: 'visible',
    overscroll: 'auto',
    scrollTop: 0,
    scrollLeft: 0,
    scrollHeight: 100,
    scrollWidth: 100,
    clientHeight: 100,
    clientWidth: 100,
    ...over,
  };
}

const style = (b: Box): ScrollStyle => b;

describe('scrollerFor', () => {
  // A row in a list inside a panel that scrolls, inside a page that does
  // not: the market's buy list.
  const row = box('row');
  const list = box('list', {overflow: 'auto', scrollHeight: 400});
  const panel = box('panel', {overflow: 'auto', scrollHeight: 900});
  const body = box('body');

  it('scrolls the nearest scroller with room', () => {
    expect(scrollerFor([row, list, panel, body], 'y', 120, style)).toBe(list);
  });

  it('passes over a scroller at its end to the one outside it', () => {
    const atEnd = {...list, scrollTop: 300};
    expect(scrollerFor([row, atEnd, panel, body], 'y', 120, style)).toBe(panel);
    // Upward from the top, the same.
    expect(scrollerFor([row, list, panel, body], 'y', -120, style)).toBe(null);
  });

  it('stops at a scroller that contains its overscroll', () => {
    const contained = {...list, scrollTop: 300, overscroll: 'contain'};
    expect(scrollerFor([row, contained, panel], 'y', 120, style)).toBe(null);
  });

  it('ignores what clips without scrolling, and what has nothing to scroll', () => {
    const hidden = box('hidden', {overflow: 'hidden', scrollHeight: 900});
    const short = box('short', {overflow: 'auto', overscroll: 'contain'});
    expect(scrollerFor([row, hidden, short, panel], 'y', 120, style)).toBe(
      panel,
    );
  });

  it('keeps the axes apart', () => {
    const wide = box('wide', {overflow: 'auto', scrollWidth: 400});
    expect(scrollerFor([row, wide], 'y', 120, style)).toBe(null);
    expect(scrollerFor([row, wide], 'x', 120, style)).toBe(wide);
  });

  it('scrolls nothing for no travel', () => {
    expect(scrollerFor([row, list], 'y', 0, style)).toBe(null);
  });
});

/** Just enough of an element and its popover for Interest. */
class FakeEl {
  readonly attrs = new Map<string, string>();
  open = false;
  source: unknown = null;
  disabled = false;
  isConnected = true;
  readonly ownerDocument: {getElementById(id: string): FakeEl | null};
  readonly localName: string;
  readonly delays: {start: string; end: string};
  constructor(
    localName: string,
    delays: {start: string; end: string},
    doc: Map<string, FakeEl>,
  ) {
    this.localName = localName;
    this.delays = delays;
    this.ownerDocument = {getElementById: id => doc.get(id) ?? null};
  }
  getAttribute(n: string): string | null {
    return this.attrs.get(n) ?? null;
  }
  hasAttribute(n: string): boolean {
    return this.attrs.has(n);
  }
  matches(sel: string): boolean {
    if (sel === ':disabled') return this.disabled;
    return sel === ':popover-open' && this.open;
  }
  showPopover(o: {source: unknown}): void {
    this.open = true;
    this.source = o.source;
  }
  hidePopover(): void {
    this.open = false;
  }
}

function world(start = '0.4s', end = '0s') {
  const doc = new Map<string, FakeEl>();
  const make = (name: string): FakeEl => new FakeEl(name, {start, end}, doc);
  const tipped = (id: string, name = 'button') => {
    const tip = make('span');
    tip.attrs.set('popover', 'hint');
    doc.set(id, tip);
    const button = make(name);
    button.attrs.set('interestfor', id);
    return {button, tip};
  };
  const view = {
    getComputedStyle: (el: FakeEl) => ({
      getPropertyValue: (p: string) =>
        p === 'interest-delay-start' ? el.delays.start : el.delays.end,
    }),
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: number) => clearTimeout(id),
  };
  const interest = new Interest(view as unknown as Window);
  const point = (...chain: FakeEl[]): void =>
    interest.point(chain as unknown as Element[]);
  return {make, tipped, interest, point};
}

describe('interestInvoker', () => {
  it('is the innermost button or link naming a popover', () => {
    const w = world();
    const label = w.make('span');
    const {button} = w.tipped('t1');
    const {button: link} = w.tipped('t2', 'a');
    const chain = [label, button, link] as unknown as Element[];
    expect(interestInvoker(chain)).toBe(button);
    expect(interestInvoker(chain.slice(2))).toBe(link);
  });

  it('is never a disabled button or any other element', () => {
    const w = world();
    const {button} = w.tipped('t1');
    button.disabled = true;
    const {button: div} = w.tipped('t2', 'div');
    expect(interestInvoker([button, div] as unknown as Element[])).toBe(null);
  });

  it('is nothing when the name leads to no popover', () => {
    const w = world();
    const button = w.make('button');
    button.attrs.set('interestfor', 'missing');
    expect(interestInvoker([button] as unknown as Element[])).toBe(null);
  });
});

describe('Interest', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows the tooltip after the start delay, anchored to its button', () => {
    const w = world();
    const {button, tip} = w.tipped('t');
    const label = w.make('span');
    w.point(label, button);
    vi.advanceTimersByTime(399);
    expect(tip.open).toBe(false);
    vi.advanceTimersByTime(1);
    expect(tip.open).toBe(true);
    expect(tip.source).toBe(button);
  });

  it('shows nothing for a pass that does not stay', () => {
    const w = world();
    const {button, tip} = w.tipped('t');
    w.point(button);
    vi.advanceTimersByTime(300);
    w.point();
    vi.advanceTimersByTime(1000);
    expect(tip.open).toBe(false);
  });

  it('does not restart the delay for moves inside the same button', () => {
    const w = world();
    const {button, tip} = w.tipped('t');
    const label = w.make('span');
    w.point(button);
    vi.advanceTimersByTime(300);
    w.point(label, button);
    vi.advanceTimersByTime(100);
    expect(tip.open).toBe(true);
  });

  it('hides after the end delay, and stays for a return within it', () => {
    const w = world('0.4s', '0.2s');
    const {button, tip} = w.tipped('t');
    w.point(button);
    vi.advanceTimersByTime(400);
    w.point();
    vi.advanceTimersByTime(100);
    expect(tip.open).toBe(true);
    w.point(button);
    vi.advanceTimersByTime(1000);
    expect(tip.open).toBe(true);
    w.point();
    vi.advanceTimersByTime(200);
    expect(tip.open).toBe(false);
  });

  it('hides the old tooltip even when the cursor crosses a gap to a new one', () => {
    const w = world('0.4s', '0.2s');
    const a = w.tipped('a');
    const b = w.tipped('b');
    w.point(a.button);
    vi.advanceTimersByTime(400);
    w.point();
    vi.advanceTimersByTime(50);
    w.point(b.button);
    vi.advanceTimersByTime(150);
    expect(a.tip.open).toBe(false);
    expect(b.tip.open).toBe(false);
    vi.advanceTimersByTime(250);
    expect(b.tip.open).toBe(true);
  });

  it('moves straight to the next tooltip when there is no end delay', () => {
    const w = world();
    const a = w.tipped('a');
    const b = w.tipped('b');
    w.point(a.button);
    vi.advanceTimersByTime(400);
    w.point(b.button);
    vi.advanceTimersByTime(0);
    expect(a.tip.open).toBe(false);
    vi.advanceTimersByTime(400);
    expect(b.tip.open).toBe(true);
  });

  it('closes a tooltip that a press opened before the delay ran out', () => {
    // The press focuses the button, and focus opens its tooltip.
    const w = world();
    const {button, tip} = w.tipped('t');
    w.point(button);
    vi.advanceTimersByTime(100);
    tip.open = true;
    w.point();
    vi.advanceTimersByTime(0);
    expect(tip.open).toBe(false);
  });

  it('closes at once on clear', () => {
    const w = world('0.4s', '1s');
    const {button, tip} = w.tipped('t');
    w.point(button);
    vi.advanceTimersByTime(400);
    w.interest.clear();
    expect(tip.open).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(tip.open).toBe(false);
  });
});

describe('scrollbarHit', () => {
  // The list measured in headed Chromium on Linux: 200x300 inside a 2px
  // border at (50, 50), 1200px of rows, a 15px bar with 18px arrows,
  // scrolled to 300. Real presses there: y 53-68 the up arrow, 72-100 the
  // track above the thumb, 150 the thumb, 250 the track below, 340 the
  // down arrow; a 50px drag of the thumb scrolled 227px.
  const list = (over: Partial<BarBox> = {}): BarBox => ({
    rect: {left: 50, top: 50},
    border: {top: 2, right: 2, bottom: 2, left: 2},
    offsetWidth: 204,
    offsetHeight: 304,
    clientWidth: 185,
    clientHeight: 300,
    scrollWidth: 185,
    scrollHeight: 1200,
    scrollTop: 300,
    scrollLeft: 0,
    ...over,
  });
  const bar = 245; // the middle of the bar, across
  const part = (y: number, box = list()) =>
    scrollbarHit(box, bar, y, 18)?.part ?? null;

  it('finds each part where Chromium has it', () => {
    expect([53, 60, 68].map(y => part(y))).toEqual(['back', 'back', 'back']);
    expect([72, 100].map(y => part(y))).toEqual(['page-back', 'page-back']);
    expect(part(150)).toBe('thumb');
    expect(part(250)).toBe('page-forward');
    expect([340, 345].map(y => part(y))).toEqual(['forward', 'forward']);
  });

  it('drags the thumb at the measured rate', () => {
    const hit = scrollbarHit(list(), bar, 150, 18);
    expect(Math.round(50 * (hit?.ratio ?? 0))).toBe(227);
  });

  it('is nothing off the bar, or with nothing to scroll', () => {
    expect(scrollbarHit(list(), 200, 150, 18)).toBe(null); // the rows
    expect(scrollbarHit(list(), 254, 150, 18)).toBe(null); // the border
    expect(part(150, list({scrollHeight: 300}))).toBe(null);
  });

  it('knows the scroll at which the thumb comes under the point', () => {
    // Scrolled there, the thumb's edge is at the point; short of it, the
    // point is still on the track.
    for (const [y, part, toward] of [
      [250, 'page-forward', -1],
      [72, 'page-back', 1],
    ] as const) {
      const {reach} = scrollbarHit(list(), bar, y, 18)!;
      expect(part2(y, reach - toward * 0.01)).toBe('thumb');
      expect(part2(y, reach + toward * 2)).toBe(part);
    }
    function part2(y: number, scrollTop: number) {
      return scrollbarHit(list({scrollTop}), bar, y, 18)?.part;
    }
  });

  it('has no arrows where the platform draws none', () => {
    // macOS: the track runs the whole height, so its top pages.
    expect(scrollbarHit(list(), bar, 53, 0)?.part).toBe('page-back');
  });

  it('finds a horizontal bar too', () => {
    const wide = list({
      scrollWidth: 800,
      scrollHeight: 285,
      offsetWidth: 204,
      clientWidth: 200,
      clientHeight: 285,
      scrollTop: 0,
    });
    const hit = scrollbarHit(wide, 100, 344, 18);
    expect(hit?.axis).toBe('x');
    expect(hit?.part).toBe('thumb');
  });
});

describe('barStep', () => {
  it('scrolls a line for an arrow and 7/8 of the view for the track', () => {
    // Measured: 40px per arrow press, 262px of a 300px view per page.
    expect(barStep('back', 300)).toBe(-40);
    expect(barStep('forward', 300)).toBe(40);
    expect(barStep('page-back', 300)).toBe(-262);
    expect(barStep('page-forward', 300)).toBe(262);
  });
});

describe('trackStep', () => {
  it('stops the track where the thumb reaches the cursor', () => {
    // However long the frame, the thumb does not run past the cursor.
    expect(trackStep('page-forward', 3000, 100, 518)).toBe(418);
    expect(trackStep('page-forward', 50, 100, 518)).toBe(50);
    expect(trackStep('page-forward', 50, 600, 518)).toBe(0);
    expect(trackStep('page-back', -3000, 300, 9)).toBe(-291);
    expect(trackStep('page-back', -50, 300, 9)).toBe(-50);
    // An arrow goes on to the end.
    expect(trackStep('forward', 3000, 100, 100)).toBe(3000);
  });
});

describe('BarRepeat', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Frames every 16ms on the fake clock, each told the time. */
  const clock: FrameClock = {
    setTimeout: (f, ms) => setTimeout(f, ms) as unknown as number,
    clearTimeout: id => clearTimeout(id),
    requestAnimationFrame: f =>
      setTimeout(() => f(Date.now()), 16) as unknown as number,
    cancelAnimationFrame: id => clearTimeout(id),
    performance: {now: () => Date.now()},
  };

  function held(at: FrameClock = clock) {
    let pages = 0;
    const repeat = new BarRepeat(at);
    repeat.start(share => (pages += share));
    return {repeat, pages: () => pages};
  }

  it('waits 250ms, then repeats a step per 50ms', () => {
    // Measured: from 250ms on, a 262px page per three 16.7ms frames.
    const h = held();
    vi.advanceTimersByTime(249);
    expect(h.pages()).toBe(0);
    vi.advanceTimersByTime(1 + 496);
    // 496ms of repeating, in 16ms frames: just under ten steps.
    expect(h.pages()).toBeCloseTo(496 / 50, 5);
  });

  it('scrolls the whole time a slow frame took', () => {
    // A renderer at a few frames a second must not stall the repeat.
    const slow: FrameClock = {
      ...clock,
      requestAnimationFrame: f =>
        setTimeout(() => f(Date.now()), 600) as unknown as number,
    };
    const h = held(slow);
    vi.advanceTimersByTime(250 + 600);
    expect(h.pages()).toBeCloseTo(600 / 50, 5);
  });

  it('catches up when its timer fires late', () => {
    // A busy main thread runs the 250ms timer late; the time since the
    // repeat was due still counts.
    const late: FrameClock = {
      ...clock,
      setTimeout: (f, ms) => setTimeout(f, ms + 500) as unknown as number,
    };
    const h = held(late);
    vi.advanceTimersByTime(750);
    expect(h.pages()).toBeCloseTo(500 / 50, 5);
  });

  it('counts the time since the last frame on the release', () => {
    // With no frame between the timer and the release, the hold still
    // scrolled for as long as it repeated.
    const none: FrameClock = {
      ...clock,
      requestAnimationFrame: () => 0,
    };
    const h = held(none);
    vi.advanceTimersByTime(250 + 300);
    h.repeat.stop();
    expect(h.pages()).toBeCloseTo(300 / 50, 5);
  });

  it('stops on the release, before or after it started repeating', () => {
    const early = held();
    vi.advanceTimersByTime(100);
    early.repeat.stop();
    vi.advanceTimersByTime(1000);
    expect(early.pages()).toBe(0);

    const late = held();
    vi.advanceTimersByTime(400);
    late.repeat.stop();
    const at = late.pages();
    expect(at).toBeCloseTo(150 / 50, 5);
    vi.advanceTimersByTime(1000);
    expect(late.pages()).toBe(at);
  });
});

describe('repeatPress', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const clock: FrameClock = {
    setTimeout: (f, ms) => setTimeout(f, ms) as unknown as number,
    clearTimeout: id => clearTimeout(id),
    requestAnimationFrame: f =>
      setTimeout(() => f(Date.now()), 16) as unknown as number,
    cancelAnimationFrame: id => clearTimeout(id),
    performance: {now: () => Date.now()},
  };

  /** The list scrollbarHit is measured on, as an element: 900px of
   * scroll, the thumb 66px long on a 264px track. */
  function scroller(overflowY = 'auto') {
    const style = {
      borderTopWidth: '2px',
      borderRightWidth: '2px',
      borderBottomWidth: '2px',
      borderLeftWidth: '2px',
      overflowX: 'hidden',
      overflowY,
    };
    const el = {
      ownerDocument: {
        defaultView: {
          getComputedStyle: () => style,
          navigator: {platform: 'Linux x86_64'},
        },
      },
      currentCSSZoom: 1,
      getBoundingClientRect: () => ({left: 50, top: 50}),
      offsetWidth: 204,
      offsetHeight: 304,
      clientWidth: 185,
      clientHeight: 300,
      scrollWidth: 185,
      scrollHeight: 1200,
      scrollLeft: 0,
      scrollTop: 0,
      scrollBy({top = 0}: {top?: number}) {
        el.scrollTop = Math.min(Math.max(el.scrollTop + top, 0), 900);
      },
    };
    return el;
  }

  it('pages until the thumb reaches the cursor, and no further', () => {
    const el = scroller();
    const cursor = {x: 245, y: 250};
    const repeat = new BarRepeat(clock);
    repeatPress(
      repeat,
      {
        kind: 'step',
        el: el as unknown as Element,
        axis: 'y',
        part: 'page-forward',
      },
      () => cursor,
    );
    vi.advanceTimersByTime(3000);
    // The thumb's far edge at the cursor: (198 - 18 - 66) x 900/198.
    expect(el.scrollTop).toBeCloseTo((114 * 900) / 198, 5);
    // On the arrow below, a track press does not go on.
    cursor.y = 340;
    vi.advanceTimersByTime(500);
    expect(el.scrollTop).toBeCloseTo((114 * 900) / 198, 5);
    // Back on the track further down, it does, to there.
    cursor.y = 330;
    vi.advanceTimersByTime(3000);
    expect(el.scrollTop).toBeCloseTo((194 * 900) / 198, 5);
    repeat.stop();
  });

  it('is no bar on a box that only keeps a gutter', () => {
    // overflow: hidden with scrollbar-gutter: stable has the same shape.
    const el = scroller('hidden') as unknown as Element;
    expect(pressScrollbar(el, 245, 250)).toBe(null);
    expect(pressScrollbar(scroller() as unknown as Element, 245, 250)).not.toBe(
      null,
    );
  });
});
