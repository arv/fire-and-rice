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
    el.scrollBy(axis === 'y' ? {top: px} : {left: px});
    moved = true;
  }
  return moved;
}
