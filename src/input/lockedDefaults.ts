/**
 * What the browser does for a real pointer and will not do for a synthetic
 * one, done here for the locked mouse instead.
 *
 * mouseCapture.ts re-dispatches every locked event at whatever lies under
 * the drawn cursor, and listeners cannot tell the difference. Default
 * actions can. An untrusted `pointerover` shows no `interestfor` tooltip,
 * and an untrusted `wheel` scrolls nothing. (Both measured on Chromium 158:
 * a synthetic hover held 700 ms opened nothing, and a synthetic wheel left
 * the list at scrollTop 0. The same gestures from a real mouse opened the
 * tooltip and scrolled 120 px.) So with the mouse locked, every tooltip in
 * the HUD came up only on a press, through the focus the press gave its
 * button, and no panel could be scrolled.
 *
 * The rules are still the platform's. The tooltip is the button's own
 * popover, shown with the button as its source so that anchor positioning
 * places it as usual, after the button's own `interest-delay`. The wheel
 * scrolls the scroller the browser would pick, by the same amount.
 */

/** The `interest-delay` initial value, for a property the engine leaves
 * unset. */
const DEFAULT_DELAY_MS = 500;

/** How far one wheel line scrolls. Chromium's figure, and the same one
 * render/camera.ts zooms by. */
const LINE_PX = 40;

/** A `<time>` as computed style writes it ('0.4s', '400ms'), in ms. */
export function delayMs(css: string): number {
  const m = /^\s*(-?[\d.]+)(ms|s)\s*$/.exec(css);
  if (m === null) return DEFAULT_DELAY_MS;
  const n = Number(m[1]) * (m[2] === 's' ? 1000 : 1);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_DELAY_MS;
}

/** The popover that the button or link `el` names in `interestfor`, or null.
 * Like the browser, this ignores a disabled button and any other element. */
export function interestTarget(el: Element): HTMLElement | null {
  if (el.localName !== 'button' && el.localName !== 'a') return null;
  // :disabled, not the property: a disabled fieldset disables it too.
  if (el.localName === 'button' && el.matches(':disabled')) return null;
  const id = el.getAttribute('interestfor');
  if (id === null || id === '') return null;
  const target = el.ownerDocument.getElementById(id);
  return target !== null && target.hasAttribute('popover')
    ? (target as HTMLElement)
    : null;
}

/** The innermost element of `chain` (innermost first) that shows a tooltip
 * when hovered. */
export function interestInvoker(chain: readonly Element[]): Element | null {
  for (const el of chain) if (interestTarget(el) !== null) return el;
  return null;
}

/**
 * Hover interest for the locked mouse. `point` is told what the drawn
 * cursor stands in, every time that changes. After the invoker's start
 * delay its tooltip comes up, and after its end delay the tooltip goes.
 */
export class Interest {
  readonly #view: Window;
  /** What the cursor stands in, and whose tooltip is up. */
  #invoker: Element | null = null;
  #shownBy: Element | null = null;
  #showing: HTMLElement | null = null;
  #show: number | null = null;
  #hide: number | null = null;

  constructor(view: Window) {
    this.#view = view;
  }

  /** The cursor now stands in `chain`, innermost first. */
  point(chain: readonly Element[]): void {
    const invoker = interestInvoker(chain);
    if (invoker === this.#invoker) return;
    const prev = this.#invoker;
    this.#invoker = invoker;
    // A press on the button focuses it (mouseCapture.ts, #focus), and focus
    // opens its tooltip too, sometimes before the delay here has run out.
    // It is the mouse's tooltip all the same, and goes when the mouse does.
    if (prev !== null && this.#shownBy === null) {
      const tip = interestTarget(prev);
      if (tip?.matches(':popover-open')) {
        this.#shownBy = prev;
        this.#showing = tip;
      }
    }
    this.#clear('show');
    if (invoker !== null && invoker === this.#shownBy) {
      // Back over the button whose tooltip is still up: it stays.
      this.#clear('hide');
      return;
    }
    const shownBy = this.#shownBy;
    if (shownBy !== null && this.#hide === null) {
      this.#later('hide', shownBy, () => this.#close());
    }
    if (invoker !== null) {
      this.#later('show', invoker, () => {
        this.#clear('hide');
        this.#close();
        this.#open(invoker);
      });
    }
  }

  /** Close everything now: the lock is gone or the match is over. */
  clear(): void {
    this.#invoker = null;
    this.#clear('show');
    this.#clear('hide');
    this.#close();
  }

  #later(kind: 'show' | 'hide', el: Element, run: () => void): void {
    const ms = delayMs(
      this.#view
        .getComputedStyle(el)
        .getPropertyValue(
          kind === 'show' ? 'interest-delay-start' : 'interest-delay-end',
        ),
    );
    const id = this.#view.setTimeout(() => {
      if (kind === 'show') this.#show = null;
      else this.#hide = null;
      run();
    }, ms);
    if (kind === 'show') this.#show = id;
    else this.#hide = id;
  }

  #clear(kind: 'show' | 'hide'): void {
    const id = kind === 'show' ? this.#show : this.#hide;
    if (id !== null) this.#view.clearTimeout(id);
    if (kind === 'show') this.#show = null;
    else this.#hide = null;
  }

  #open(invoker: Element): void {
    const tip = invoker.isConnected ? interestTarget(invoker) : null;
    if (tip === null) return;
    this.#shownBy = invoker;
    this.#showing = tip;
    if (tip.matches(':popover-open')) return; // up already, by keyboard focus
    try {
      // The source is what the browser would anchor it to.
      tip.showPopover({source: invoker as HTMLElement});
    } catch {
      /* Not in the document any more. */
    }
  }

  #close(): void {
    const tip = this.#showing;
    this.#showing = null;
    this.#shownBy = null;
    if (tip === null || !tip.matches(':popover-open')) return;
    tip.hidePopover();
  }
}

/** The scroll position and extent of an element along one axis. */
export interface ScrollBox {
  readonly scrollTop: number;
  readonly scrollLeft: number;
  readonly scrollHeight: number;
  readonly scrollWidth: number;
  readonly clientHeight: number;
  readonly clientWidth: number;
}

/** What scrollerFor reads from an element's computed style. */
export interface ScrollStyle {
  readonly overflow: string;
  readonly overscroll: string;
}

/**
 * Which element a wheel turned over `chain` (innermost first) scrolls by
 * `delta` along `axis`. The browser's rule: the nearest scroll container
 * with room to move that way. A container with `overscroll-behavior` other
 * than `auto` ends the search even with no room, which stops the wheel at
 * a panel's end instead of passing it on to what lies behind.
 */
export function scrollerFor<T extends ScrollBox>(
  chain: readonly T[],
  axis: 'x' | 'y',
  delta: number,
  style: (el: T) => ScrollStyle,
): T | null {
  if (delta === 0) return null;
  for (const el of chain) {
    const {overflow, overscroll} = style(el);
    if (overflow !== 'auto' && overflow !== 'scroll') continue;
    const pos = axis === 'y' ? el.scrollTop : el.scrollLeft;
    const max =
      axis === 'y'
        ? el.scrollHeight - el.clientHeight
        : el.scrollWidth - el.clientWidth;
    if (max > 0 && (delta > 0 ? pos < max - 0.5 : pos > 0.5)) return el;
    if (max > 0 && overscroll !== 'auto') return null;
  }
  return null;
}

/** A wheel's travel in pixels: lines and pages turned into what they
 * scroll. */
export function wheelPixels(delta: number, mode: number, page: number): number {
  if (mode === 1) return delta * LINE_PX;
  if (mode === 2) return delta * page;
  return delta;
}

/**
 * The CSS zoom `el` is drawn at, the HUD's included (hud.css zooms it by
 * --scale). The cursor and the wheel move in the window's pixels and a
 * scroller counts its own, which are that many times larger on screen: a
 * 100px wheel over a list at zoom 0.8 scrolls it 125 (measured).
 */
function zoomOf(el: Element): number {
  const z = el.currentCSSZoom;
  return z > 0 ? z : 1;
}

/**
 * Scroll whatever the wheel event `e` would have scrolled, starting from
 * the chain under the drawn cursor. True if anything scrolled.
 */
export function scrollFor(chain: readonly Element[], e: WheelEvent): boolean {
  const view = chain[0]?.ownerDocument.defaultView;
  if (!view) return false;
  const read = (axis: 'x' | 'y') => (el: Element) => {
    const s = view.getComputedStyle(el);
    return {
      overflow: axis === 'y' ? s.overflowY : s.overflowX,
      overscroll: axis === 'y' ? s.overscrollBehaviorY : s.overscrollBehaviorX,
    };
  };
  let moved = false;
  for (const axis of ['x', 'y'] as const) {
    const raw = axis === 'y' ? e.deltaY : e.deltaX;
    const el = scrollerFor(chain, axis, raw, read(axis));
    if (el === null) continue;
    const px = wheelPixels(
      raw,
      e.deltaMode,
      axis === 'y' ? el.clientHeight : el.clientWidth,
    );
    // A page is the scroller's own already; pixels and lines are the
    // window's.
    const local = e.deltaMode === 2 ? px : px / zoomOf(el);
    el.scrollBy(axis === 'y' ? {top: local} : {left: local});
    moved = true;
  }
  return moved;
}

// --- Scrollbars -------------------------------------------------------------

/** What a scrollbar is made of, along its axis: arrow, track, thumb. */
export type BarPart =
  | 'back'
  | 'forward'
  | 'page-back'
  | 'page-forward'
  | 'thumb';

/** The box scrollbarHit reads: the scroller's scroll state, where it is on
 * screen, its borders, and its outer size. */
export interface BarBox extends ScrollBox {
  readonly rect: {readonly left: number; readonly top: number};
  readonly border: {
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly offsetWidth: number;
  readonly offsetHeight: number;
}

/** A press on a scrollbar: which one, which part of it, how far the
 * scroller moves for each pixel the thumb is dragged, and, on the track,
 * the scroll at which the thumb's near edge reaches the point. */
export interface BarHit {
  readonly axis: 'x' | 'y';
  readonly part: BarPart;
  readonly ratio: number;
  readonly reach: number;
}

/**
 * Which part of `box`'s scrollbar the point (x, y) is on, or null if none.
 *
 * The DOM does not tell where the thumb is, so this is the browser's
 * geometry, measured on Chromium (Linux, a 15px bar with
 * `scrollbar-color`): an arrow button at each end `arrow` px long, a thumb
 * as long as the track times the visible share (never shorter than the bar
 * is thick), and the thumb's travel matching the scroll range. A 50px drag
 * there scrolled 227px, which is what this ratio gives. A scroller with no
 * room to scroll has no part to press.
 */
export function scrollbarHit(
  box: BarBox,
  x: number,
  y: number,
  arrow: number,
): BarHit | null {
  const inner = {
    left: box.rect.left + box.border.left,
    top: box.rect.top + box.border.top,
  };
  const vThick =
    box.offsetWidth - box.clientWidth - box.border.left - box.border.right;
  const hThick =
    box.offsetHeight - box.clientHeight - box.border.top - box.border.bottom;
  const inV =
    vThick > 0 &&
    x >= inner.left + box.clientWidth &&
    x < inner.left + box.clientWidth + vThick &&
    y >= inner.top &&
    y < inner.top + box.clientHeight;
  const inH =
    hThick > 0 &&
    y >= inner.top + box.clientHeight &&
    y < inner.top + box.clientHeight + hThick &&
    x >= inner.left &&
    x < inner.left + box.clientWidth;
  if (!inV && !inH) return null;
  const axis = inV ? 'y' : 'x';
  const thick = inV ? vThick : hThick;
  const view = inV ? box.clientHeight : box.clientWidth;
  const range = (inV ? box.scrollHeight : box.scrollWidth) - view;
  if (range <= 0) return null;
  const pos = inV ? box.scrollTop : box.scrollLeft;
  const at = inV ? y - inner.top : x - inner.left;
  const track = Math.max(view - 2 * arrow, 0);
  const thumb = Math.min(
    Math.max((track * view) / (view + range), thick),
    track,
  );
  const travel = track - thumb;
  const ratio = travel > 0 ? range / travel : 0;
  const thumbStart = arrow + (travel * pos) / range;
  let part: BarPart;
  let edge = pos;
  if (at < arrow) part = 'back';
  else if (at >= view - arrow) part = 'forward';
  else if (at < thumbStart) {
    part = 'page-back';
    edge = (at - arrow) * ratio;
  } else if (at >= thumbStart + thumb) {
    part = 'page-forward';
    edge = (at - arrow - thumb) * ratio;
  } else part = 'thumb';
  return {axis, part, ratio, reach: Math.min(Math.max(edge, 0), range)};
}

/** How far a press on an arrow or the track scrolls: a line, or a page
 * (Chromium's 7/8 of what is in view: 262px of 300, measured). */
export function barStep(part: BarPart, view: number): number {
  switch (part) {
    case 'back':
      return -LINE_PX;
    case 'forward':
      return LINE_PX;
    case 'page-back':
      return -Math.floor(view * 0.875);
    case 'page-forward':
      return Math.floor(view * 0.875);
    case 'thumb':
      return 0;
  }
}

/** Arrow buttons: 18px on a 15px bar, measured in Chromium on Linux.
 * Windows is assumed to draw the same, and macOS draws none (neither
 * measured). */
function arrowLength(el: Element, thick: number): number {
  const nav = el.ownerDocument.defaultView?.navigator;
  if (nav?.platform.startsWith('Mac')) return 0;
  return Math.round((thick * 18) / 15);
}

/** A thumb being dragged: start from the scroll it had, and move it by the
 * cursor's travel along the bar (window pixels) times the ratio (scroll
 * per window pixel, the zoom taken into it). */
export interface ThumbDrag {
  readonly el: Element;
  readonly axis: 'x' | 'y';
  readonly ratio: number;
  readonly from: number;
  readonly start: number;
}

/** What part of `el`'s scrollbar is at the window point (x, y), worked in
 * the scroller's own pixels, and the zoom between the two; null off it. */
export function barAt(
  el: Element,
  x: number,
  y: number,
): {hit: BarHit; zoom: number} | null {
  const view = el.ownerDocument.defaultView;
  if (!view) return null;
  const s = view.getComputedStyle(el);
  const r = el.getBoundingClientRect();
  const zoom = zoomOf(el);
  const border = {
    top: parseFloat(s.borderTopWidth) || 0,
    right: parseFloat(s.borderRightWidth) || 0,
    bottom: parseFloat(s.borderBottomWidth) || 0,
    left: parseFloat(s.borderLeftWidth) || 0,
  };
  const h = el as HTMLElement;
  const box: BarBox = {
    rect: {left: 0, top: 0},
    border,
    offsetWidth: h.offsetWidth,
    offsetHeight: h.offsetHeight,
    scrollTop: el.scrollTop,
    scrollLeft: el.scrollLeft,
    scrollHeight: el.scrollHeight,
    scrollWidth: el.scrollWidth,
    clientHeight: el.clientHeight,
    clientWidth: el.clientWidth,
  };
  const thick = Math.max(
    h.offsetWidth - el.clientWidth - border.left - border.right,
    h.offsetHeight - el.clientHeight - border.top - border.bottom,
    0,
  );
  const hit = scrollbarHit(
    box,
    (x - r.left) / zoom,
    (y - r.top) / zoom,
    arrowLength(el, thick),
  );
  if (hit === null) return null;
  // Only a scroll container draws a bar: a gutter (scrollbar-gutter) on a
  // clipped box is the same shape and empty.
  const overflow = hit.axis === 'y' ? s.overflowY : s.overflowX;
  return overflow === 'auto' || overflow === 'scroll' ? {hit, zoom} : null;
}

/** How far a repeating track press may scroll `el` now: `by`, cut short
 * where the thumb's edge reaches the cursor, which is where the native
 * track stops however long the frame was. */
export function trackStep(
  part: BarPart,
  by: number,
  pos: number,
  reach: number,
): number {
  if (part === 'page-forward') return Math.max(Math.min(by, reach - pos), 0);
  if (part === 'page-back') return Math.min(Math.max(by, reach - pos), 0);
  return by;
}

/** A press on a scrollbar: the thumb starts a drag, an arrow or the track
 * steps at once and then repeats while held (BarRepeat). */
export type BarPress =
  | {readonly kind: 'thumb'; readonly drag: ThumbDrag}
  | {
      readonly kind: 'step';
      readonly el: Element;
      readonly axis: 'x' | 'y';
      readonly part: BarPart;
    };

/**
 * Press `el`'s scrollbar at (x, y), if that is where the point is. Null
 * when it is not on a scrollbar (or on one with nowhere to go), so the
 * press is an ordinary one.
 */
export function pressScrollbar(
  el: Element,
  x: number,
  y: number,
): BarPress | null {
  const at = barAt(el, x, y);
  if (at === null) return null;
  const {hit, zoom} = at;
  if (hit.part === 'thumb') {
    return {
      kind: 'thumb',
      drag: {
        el,
        axis: hit.axis,
        ratio: hit.ratio / zoom,
        from: hit.axis === 'y' ? y : x,
        start: hit.axis === 'y' ? el.scrollTop : el.scrollLeft,
      },
    };
  }
  const by = barStep(
    hit.part,
    hit.axis === 'y' ? el.clientHeight : el.clientWidth,
  );
  el.scrollBy(hit.axis === 'y' ? {top: by} : {left: by});
  return {kind: 'step', el, axis: hit.axis, part: hit.part};
}

/** How long a held arrow or track waits before it repeats, and how fast it
 * then goes: a step per 50ms, scrolled a little every frame. Measured in
 * headed Chromium: the first step, then from 250ms on 87px a frame on a
 * 300px track (a 262px page per three frames) and 13px a frame on an
 * arrow (a 40px line per three). */
export const REPEAT_DELAY_MS = 250;
export const REPEAT_STEP_MS = 50;

/** As much of a window as BarRepeat uses. */
export interface FrameClock {
  setTimeout(f: () => void, ms: number): number;
  clearTimeout(id: number): void;
  requestAnimationFrame(f: (now: number) => void): number;
  cancelAnimationFrame(id: number): void;
  /** The clock the frames are timed by. */
  readonly performance: {now(): number};
}

/**
 * A held arrow or track, repeating: after REPEAT_DELAY_MS, `step` is
 * told every frame what share of one press the time since the last one
 * is worth (see repeatPress for what it does with it).
 */
export class BarRepeat {
  readonly #clock: FrameClock;
  #timer: number | null = null;
  #frame: number | null = null;
  #tick: ((now: number) => void) | null = null;

  constructor(clock: FrameClock) {
    this.#clock = clock;
  }

  start(step: (share: number) => void): void {
    this.stop();
    // Timed from when the repeat is due, not from the timer or the first
    // frame: a late timer or a slow frame then scrolls the whole time it
    // took, as the native repeat does, rather than nothing.
    let last = this.#clock.performance.now() + REPEAT_DELAY_MS;
    const tick = (now: number): void => {
      const dt = now - last;
      last = now;
      if (dt > 0) step(dt / REPEAT_STEP_MS);
    };
    const frame = (now: number): void => {
      tick(now);
      this.#frame = this.#clock.requestAnimationFrame(frame);
    };
    this.#timer = this.#clock.setTimeout(() => {
      this.#timer = null;
      this.#tick = tick;
      frame(this.#clock.performance.now());
    }, REPEAT_DELAY_MS);
  }

  /** The button came up, or the lock went: the time since the last frame
   * still counts. */
  stop(): void {
    this.#tick?.(this.#clock.performance.now());
    if (this.#timer !== null) this.#clock.clearTimeout(this.#timer);
    if (this.#frame !== null) this.#clock.cancelAnimationFrame(this.#frame);
    this.#timer = null;
    this.#frame = null;
    this.#tick = null;
  }
}

/**
 * Repeat a step press of `press` while held, with the cursor's position
 * read from `cursor` each frame. As natively, it goes on only while the
 * cursor is on the part pressed: the track stops once the thumb has come
 * under the cursor (and never runs past it), and moving off the part
 * pauses it until the cursor returns.
 */
export function repeatPress(
  repeat: BarRepeat,
  press: Extract<BarPress, {kind: 'step'}>,
  cursor: () => {x: number; y: number},
): void {
  const {el, axis, part} = press;
  repeat.start(share => {
    const {x, y} = cursor();
    const hit = barAt(el, x, y)?.hit;
    if (hit?.axis !== axis || hit.part !== part) return;
    const view = axis === 'y' ? el.clientHeight : el.clientWidth;
    const pos = axis === 'y' ? el.scrollTop : el.scrollLeft;
    const by = trackStep(part, barStep(part, view) * share, pos, hit.reach);
    el.scrollBy(axis === 'y' ? {top: by} : {left: by});
  });
}

/** Where a thumb drag puts the scroller with the cursor at `at` along the
 * bar's axis. */
export function dragThumb(drag: ThumbDrag, at: number): void {
  const to = drag.start + (at - drag.from) * drag.ratio;
  if (drag.axis === 'y') drag.el.scrollTop = to;
  else drag.el.scrollLeft = to;
}
