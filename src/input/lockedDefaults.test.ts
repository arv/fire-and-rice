import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  delayMs,
  Interest,
  interestInvoker,
  type ScrollBox,
  type ScrollStyle,
  scrollerFor,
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
