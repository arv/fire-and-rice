import {cursorArt, cursorNamed, type CursorName} from '../ui/cursorArt.ts';
import {viewSettings} from '../ui/viewSettings.ts';
import {
  BarRepeat,
  dragThumb,
  Interest,
  pressScrollbar,
  repeatPress,
  scrollFor,
  type ThumbDrag,
} from './lockedDefaults.ts';

// Same escalation as ui/store.ts: the installed capture below is
// module-level state, and a hot swap would strand it — a locked pointer, a
// drawn cursor and a window full of listeners owned by a module nothing
// left alive can reach to take them down.
if (import.meta.hot) {
  import.meta.hot.accept(() => import.meta.hot?.invalidate());
}

/**
 * Mouse capture: the pointer stops belonging to the desktop and starts
 * belonging to the game.
 *
 * Full screen does not hand a page the screen's edges. On macOS the top
 * few pixels stay the menu bar's however full the screen is: push the
 * cursor into them and the bar slides down over the map, taking the cursor
 * with it — which is exactly the gesture edge scrolling asks for, every
 * time the camera goes north. edgeScroll.ts shapes its ramp around that
 * (full speed twelve pixels in, so nobody has any reason to push further)
 * and holds the push while the cursor is away. Both are mitigations for a
 * cursor we do not own.
 *
 * The Pointer Lock API is the one way to own it. Locked, the mouse stops
 * reporting a position and starts reporting movement: there is no cursor
 * to lose to the menu bar, none to strand on a second display, and no
 * click that lands on another window. What it costs is everything the
 * position was doing for us. Nothing hovers, nothing is under anything,
 * every event arrives at the lock target with coordinates that mean
 * nothing, and the arrow the player steers has to be drawn by us.
 *
 * So this module keeps the position itself, and puts it back into the
 * stream the rest of the game already reads. A locked event is caught at
 * the window in the capture phase, stopped there, and re-dispatched at
 * whatever `elementFromPoint` finds under the drawn arrow with clientX and
 * clientY rewritten — plus the boundary events (over/out, enter/leave)
 * that a moving cursor would have produced and a locked one never does.
 * Downstream, picking, the HUD's buttons, the tooltips and the edge scroll
 * all read the same fields off the same event types as ever and never
 * learn the difference.
 *
 * The seams are the browser's default actions, which no synthetic event
 * gets. Each is handled rather than hidden:
 *
 * - `:hover` is the browser's own, and no synthetic event sets it. Every
 *   hover rule in the document is mirrored onto a `.vhover` class this
 *   module puts on the hovered chain, so the HUD lights up under the drawn
 *   cursor the way it does under the real one. (See hoverAlias and #mirror.)
 * - Hover interest: a synthetic hover opens no `interestfor` tooltip. The
 *   hovered chain drives lockedDefaults.ts's Interest instead, with the
 *   button's own delays.
 * - A synthetic wheel scrolls nothing, and the real one scrolls whatever
 *   lies under the frozen OS cursor. The real one is cancelled, and unless
 *   a listener takes the synthetic one (the camera over the map does), the
 *   scroller the browser would have picked under the drawn cursor is
 *   scrolled from here (lockedDefaults.ts, scrollFor).
 * - A synthetic press does not drive a native control the way a real one
 *   does. In a match those are the menu's volume slider and the
 *   scrollbars, and both get driven from the virtual position directly.
 *
 * Two rates matter, and they are not the same rate. A locked pointer is
 * not coalesced to the frame the way a loose one is: measured on Chrome
 * 151 / macOS, one gesture that produced 297 pointermoves unlocked
 * produced 719 locked — the mouse's own rate, and a gaming mouse reports
 * far faster still (controls.ts says the same thing about its hover scan).
 * Relaying every one of those would hand the game two and a half times the
 * events it was written for, each one costing a hit test that flushes
 * layout — main-thread work that lands as the very lag the drawn cursor is
 * trying not to have. So the expensive half is coalesced back to the frame
 * the way the platform would have, while the cheap half is not.
 *
 * Latency is the one thing a drawn cursor cannot simply match. The real
 * one is composited by the window server the instant the mouse moves and
 * never waits for a page; ours is a DOM element that waits for the main
 * thread, and on the frame where the renderer is busy it waits longer. So
 * the two halves of a move are split. Position and sprite ride on
 * `pointerrawupdate`, which the engine delivers at the device's own rate,
 * unthrottled and ahead of the frame-aligned `pointermove` — and the
 * handler does nothing but a compositor-only transform. Everything
 * expensive — the hit test, the boundary events, the class churn, the
 * relay to the page — stays on `pointermove`, where the game wanted it
 * anyway, and runs after the cursor has already been put where it belongs.
 * (Where there is no raw update — Safari, Firefox — `pointermove` steers
 * as before; the flag below is set by the first one that arrives rather
 * than by sniffing for support.)
 *
 * None of which is the largest term. A drawn cursor is only as fresh as
 * the frame carrying it, and when the game falls to thirty frames a second
 * the hand is ahead of it by a frame it can feel.
 *
 * Sensitivity is not one of the seams. A locked mouse reports the same
 * accelerated movement the desktop was moving the real cursor by, so
 * driving the drawn one from it one-for-one keeps the player's own
 * tracking speed and acceleration curve exactly — there is no sensitivity
 * setting here because there is nothing for one to correct. The one thing
 * that does need correcting is a unit mismatch under HiDPI and page zoom,
 * and that is measured off the real cursor before the lock (see
 * #calibrate) rather than guessed at.
 *
 * So it is on by default and the player may turn it off, in the settings
 * (viewSettings.ts, captureMouse): with a GPU to spare it plays as well as
 * the real cursor, and on a machine that cannot keep the frame rate up the
 * system's own cursor, which never lags, is one checkbox away. Full screen
 * is when it applies: asking for the whole screen is asking to play with the
 * whole screen, and in a window the pointer has somewhere else to be.
 *
 * Esc is the other platform question, and it is already answered: the
 * browser exits a pointer lock on Esc the way it exits fullscreen, and
 * ui/fullscreen.ts's guardEsc — held for the whole match — borrows the key
 * through the Keyboard Lock API wherever the engine has one. Where it does
 * not (Firefox, Safari), Esc releases the pointer, and that release is
 * taken at face value: a player who let the mouse go is not dragged back
 * on their next click.
 */

/** The class a hovered element wears while the pointer is ours. */
const VHOVER = 'vhover';

/**
 * How long the owed move may wait when no frame comes to collect it.
 *
 * The frame is the right moment for it — see #owe — but it cannot be the
 * only moment. Measured on a software-rendered headless run at 1.4 frames
 * a second, a purely frame-bound relay delivered nothing to the game for
 * the better part of a second while the cursor went on moving normally: a
 * renderer having a bad frame must not also stop the game hearing about
 * the mouse. Thirty-two milliseconds is two frames of grace, so on any
 * machine keeping up it never fires at all.
 */
const STALL_MS = 32;

/**
 * ?capture=window takes the lock in a window, without waiting for full
 * screen — a development aid, and the only practical way to work on this
 * module. Everything below is reachable in earnest only through a
 * fullscreen the browser grants from a gesture and drops on a reload,
 * which is a poor place to debug from. The setting still has to be on.
 */
const FORCED =
  import.meta.env.DEV &&
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).get('capture') === 'window';

/** Safari's older spelling. */
interface PrefixedDocument extends Document {
  webkitFullscreenElement?: Element | null;
}

function fullscreenActive(doc: Document): boolean {
  const d = doc as PrefixedDocument;
  return (d.fullscreenElement ?? d.webkitFullscreenElement ?? null) !== null;
}

/** The game has the screen: full screen, or the development flag above. */
function immersive(doc: Document): boolean {
  return FORCED || fullscreenActive(doc);
}

/**
 * Call `fire` on the first gesture the browser would honor a request from;
 * the returned function stops listening. Escape is left out on purpose: it
 * is the key that means "get me out of here", and answering it by taking
 * the pointer would trap the player with the one key they reached for.
 *
 * A button's release, not its press. The press is also the start of
 * whatever the player meant by it: a drag on the map has already taken the
 * platform's pointer capture by the time a window listener hears the press,
 * and a lock taken then would start relaying that drag's moves to whatever
 * the cursor crosses instead of to the map holding it. After the release
 * there is no press for the lock to land in the middle of.
 */
function onGesture(target: EventTarget, fire: () => void): () => void {
  const onPointer = (e: Event): void => {
    if (e.isTrusted) fire();
  };
  const onKey = (e: Event): void => {
    const key = (e as KeyboardEvent).key;
    if (e.isTrusted && key !== 'Escape' && key !== 'Unidentified') fire();
  };
  target.addEventListener('pointerup', onPointer);
  target.addEventListener('keydown', onKey);
  return () => {
    target.removeEventListener('pointerup', onPointer);
    target.removeEventListener('keydown', onKey);
  };
}

/**
 * A movement's worth of travel, clamped to the window. The clamp is the
 * whole feature — no arithmetic here ever puts the drawn cursor where the
 * menu bar lives, because there is nowhere outside the window to put it.
 */
export function slide(pos: number, delta: number, extent: number): number {
  return Math.min(Math.max(pos + delta, 0), Math.max(extent - 1, 0));
}

/**
 * The first entry of `a` that also appears in `b`, or null. Both are
 * inclusive ancestor chains, innermost first, so this is the nearest
 * common ancestor — what a boundary crossing pivots on, and what the DOM
 * gives a click whose press and release landed on different elements.
 */
export function commonAncestor<T>(a: readonly T[], b: readonly T[]): T | null {
  for (const node of a) if (b.includes(node)) return node;
  return null;
}

/**
 * Which elements a cursor stepping from the `prev` chain to the `next` one
 * has left and which it has entered — everything below the common
 * ancestor, on each side. `left` is innermost first and `entered`
 * outermost first, which is the order the two events want dispatching in.
 */
export function boundary<T>(
  prev: readonly T[],
  next: readonly T[],
): {left: T[]; entered: T[]} {
  const pivot = commonAncestor(prev, next);
  const upto = (chain: readonly T[]): T[] => {
    const end = pivot === null ? chain.length : chain.indexOf(pivot);
    return chain.slice(0, end === -1 ? chain.length : end);
  };
  return {left: upto(prev), entered: upto(next).reverse()};
}

/**
 * The same selector, hovering on our terms instead of the browser's, or
 * null for a selector with no hover in it. `:not(:hover)` inverts to
 * `:not(.vhover)` on the same substitution, which is the right answer for
 * the neutralizers the HUD uses on touch screens.
 *
 * A selector list keeps only the branches that hover. The HUD writes rules
 * like `#ui button.active, #ui button.active:hover:not(:disabled)`, and
 * copying such a list whole would carry the first branch along with the
 * second — restating a resting style at the end of the document, where it
 * outranks every equally specific rule that was meant to follow it.
 */
export function hoverAlias(selector: string): string | null {
  if (!selector.includes(':hover')) return null;
  const hovering = splitList(selector).filter(branch =>
    branch.includes(':hover'),
  );
  if (hovering.length === 0) return null;
  return hovering.join(', ').replaceAll(':hover', `.${VHOVER}`);
}

/**
 * A selector list split on its top-level commas — the ones between
 * branches, not the ones inside `:is(a, b)` or `[attr="x,y"]`.
 */
function splitList(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote !== '') {
      if (ch === quote && selector[i - 1] !== '\\') quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(selector.slice(start).trim());
  return parts.filter(p => p !== '');
}

/** Events that carry a position and have to be re-aimed. */
const RELAYED = [
  'pointermove',
  'pointerdown',
  'pointerup',
  'mousemove',
  'mousedown',
  'mouseup',
  'click',
  'auxclick',
  'dblclick',
  'contextmenu',
  'wheel',
] as const;

/** Boundary events, which a locked pointer produces none of that mean
 * anything: whatever the engine sends is about the lock target, not about
 * where the player is looking. Eaten here and reissued below. */
const EATEN = [
  'pointerover',
  'pointerout',
  'pointerenter',
  'pointerleave',
  'mouseover',
  'mouseout',
  'mouseenter',
  'mouseleave',
] as const;

/** The inclusive ancestor chain of an element, innermost first. */
function chainOf(el: Element | null): Element[] {
  const chain: Element[] = [];
  for (let node = el; node !== null; node = node.parentElement)
    chain.push(node);
  return chain;
}

/**
 * The cursor the browser would have shown over `el`, as one of the game's
 * (ui/cursorArt.ts). An armed order names itself in `data-cursor` on the
 * element that shows it, since its CSS falls back to a plain crosshair;
 * anything else is read off the computed `cursor`, and whatever is not one
 * of ours (text, auto) is the arrow.
 */
function shapeAt(el: Element | null): CursorName {
  if (el === null) return 'default';
  const marked = el.closest<HTMLElement>('[data-cursor]')?.dataset.cursor;
  if (marked !== undefined) {
    const named = cursorNamed(marked);
    if (named !== null) return named;
  }
  return cursorNamed(getComputedStyle(el).cursor) ?? 'default';
}

/**
 * One live capture: the lock, the drawn cursor, and the event plumbing
 * that connects the two. Built by installMouseCapture for the life of a
 * match; nothing here outlives the world it steers.
 */
class MouseCapture {
  readonly #doc: Document;
  readonly #root: HTMLElement;
  readonly #off = new AbortController();
  readonly #cursor: HTMLDivElement;
  readonly #sheet: HTMLStyleElement;
  readonly #interest: Interest;
  readonly #mirrored = new WeakSet<CSSStyleSheet>();
  /** How many stylesheets the last mirror pass saw — a panel mounting
   * brings its own, and this is how we notice cheaply. */
  #sheetCount = -1;
  /** The virtual position: where the player believes the pointer is. */
  #x = 0;
  #y = 0;
  /**
   * Reported movement per pixel of real travel — the player's own mouse
   * settings, measured rather than assumed. See #calibrate.
   */
  #gain = 1;
  #travelled = 0;
  #reported = 0;
  #shape: CursorName | null = null;
  /** Watches what the cursor stands over, and everything it is inside, for
   * a change of cursor that moves nothing: an order armed from the keyboard,
   * a drag taking hold, a button going disabled. Not their style: HUD
   * elements rewrite inline styles every frame, and the one inline cursor
   * there is (the canvas's) changes with data-cursor. */
  readonly #watch = new MutationObserver(() => this.#reshape());
  /** The hovered chain, innermost first, and where the last press landed. */
  #chain: Element[] = [];
  #pressed: Element[] = [];
  /** An element that took the pointer with setPointerCapture during a
   * press (the rig's middle-drag does), and the slider being dragged. */
  #held: Element | null = null;
  #heldId = 1;
  #slider: HTMLInputElement | null = null;
  /** The scrollbar thumb being dragged, from the press to the release. */
  #thumb: ThumbDrag | null = null;
  /** The last primary press was on a scrollbar, so its click is none: a
   * real press there fires the down and the up and no click (measured). */
  #onBar = false;
  /** A held arrow or track, repeating until the release. */
  readonly #repeat: BarRepeat;
  /** The move that is owed to the page: the last event to stand as its
   * template, the travel to report on it, when the last one went out, and
   * the timer that pays the tail if the mouse stops. Same shape as
   * controls.ts's once-a-frame hover scan, and for the same reason. */
  #pending: MouseEvent | null = null;
  #owedX = 0;
  #owedY = 0;
  #frame: number | null = null;
  #timer: number | null = null;
  /** The window's size, read on resize instead of per event. The raw
   * stream runs at the mouse's rate — a thousand a second on some — and
   * nothing on that path should be touching the DOM to ask a question
   * whose answer changes twice a session. */
  #w = 0;
  #h = 0;

  /** Set by the first pointerrawupdate to arrive. From then on the raw
   * stream steers the cursor and pointermove stops touching the position,
   * or the same travel would be counted twice. */
  #fast = false;
  /** Chromium reports one bogus movement immediately after a lock — the
   * jump from wherever the cursor was to wherever it warped it. Nobody
   * asked for that travel, so the first one after engaging is dropped. */
  #settling = false;
  /** The player let the lock go (Esc, or the browser did it for them).
   * Honored until they ask again, so a click is never a way back into
   * something they just left. */
  #declined = false;
  #disarm: (() => void) | null = null;
  #on = false;

  constructor(doc: Document) {
    this.#doc = doc;
    this.#root = doc.documentElement;
    // Where the drawn cursor stands if it is never told otherwise — a
    // player who reached full screen by keyboard alone has given us no
    // position to inherit, and the corner is the one place a cursor must
    // not appear in a game that scrolls from its edges.
    this.#measure();
    this.#x = this.#w / 2;
    this.#y = this.#h / 2;

    this.#cursor = doc.createElement('div');
    this.#cursor.setAttribute('aria-hidden', 'true');
    // Fixed, unhittable, and above the HUD's whole z scale. It cannot
    // outrank the top layer a tooltip's popover lives in by number alone,
    // so it is a popover itself — see #promote. No shadow of its own: a
    // picture that has one carries it (ui/cursorArt.ts), so the drawn
    // cursor and the system's look the same.
    this.#cursor.style.cssText =
      'position:fixed; left:0; top:0; margin:0; padding:0; border:0; background:transparent;' +
      ' pointer-events:none; display:none; will-change:transform; overflow:visible;' +
      ' z-index:2147483647;';
    this.#cursor.popover = 'manual';
    doc.body.appendChild(this.#cursor);

    this.#sheet = doc.createElement('style');
    this.#interest = new Interest(doc.defaultView ?? window);
    this.#repeat = new BarRepeat(doc.defaultView ?? window);

    const signal = this.#off.signal;
    for (const type of RELAYED) {
      doc.defaultView?.addEventListener(type, this.#onRaw, {
        capture: true,
        passive: false,
        signal,
      });
    }
    // Ahead of the frame: see the note on latency at the top.
    doc.defaultView?.addEventListener('pointerrawupdate', this.#onFast, {
      capture: true,
      signal,
    });
    for (const type of EATEN) {
      doc.defaultView?.addEventListener(type, this.#onEaten, {
        capture: true,
        signal,
      });
    }
    // Where the drawn cursor starts: exactly where the real one stopped.
    // This listener never fires while locked — the interceptor above takes
    // those first — so what it holds is always the last honest position.
    doc.defaultView?.addEventListener(
      'pointermove',
      e => {
        if (!e.isTrusted || e.pointerType !== 'mouse') return;
        this.#calibrate(e);
        this.#x = e.clientX;
        this.#y = e.clientY;
      },
      {signal},
    );
    doc.defaultView?.addEventListener('resize', () => this.#resized(), {
      signal,
    });
    doc.addEventListener('pointerlockchange', () => this.#lockChanged(), {
      signal,
    });
    // A refusal — no transient activation, or a browser still cooling down
    // from the last Esc. Wait for a gesture and ask again on that.
    doc.addEventListener('pointerlockerror', () => this.#arm(), {signal});
    // The state this follows is fullscreen's, read through the module that
    // owns it; only the timing comes from the events, and prefixed engines
    // announce it under the older name.
    for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
      doc.addEventListener(
        type,
        () => {
          // Leaving full screen ends the argument: whatever the player did
          // to the lock last time is forgotten, and re-entering offers it
          // again from scratch.
          if (!fullscreenActive(this.#doc)) this.#declined = false;
          this.sync();
        },
        {signal},
      );
    }
    // A tooltip going up (or any popover) enters the top layer above
    // everything already in it, the drawn cursor included. Toggles do not
    // bubble, so this listens where every event passes: the capture phase
    // at the document.
    // Content scrolled under a cursor that stayed put (the wheel, a
    // scrollbar, the game) puts something else under it, and the browser
    // moves the hover there without a move; so does this. Scroll events do
    // not bubble either, and come at most once a frame.
    doc.addEventListener(
      'scroll',
      () => {
        if (this.#on) this.#hover();
      },
      {capture: true, passive: true, signal},
    );
    doc.addEventListener(
      'toggle',
      e => {
        if (this.#on && e.target !== this.#cursor) this.#promote();
      },
      {capture: true, signal},
    );
  }

  /** Live: is the pointer ours this instant? */
  get engaged(): boolean {
    return this.#on;
  }

  /**
   * Aim the rest of this gesture at `el`, whatever the drawn cursor goes
   * on to stand over — the capture the platform would have granted, kept
   * here instead because it will not grant one while it is locked. See
   * capturePointer, the only caller.
   */
  hold(el: Element, pointerId: number): void {
    this.#held = el;
    this.#heldId = pointerId;
  }

  /** Whether `el` is what hold was last given, for this press. */
  holding(el: Element): boolean {
    return this.#held === el;
  }

  /** Take the lock, or give it up — whichever the screen, the platform and
   * the player's last word between them ask for. */
  sync(): void {
    const want =
      viewSettings().captureMouse &&
      capturable() &&
      !this.#declined &&
      immersive(this.#doc);
    if (want === this.#on) return;
    if (want) this.#request();
    else this.#doc.exitPointerLock();
  }

  /** The player asked again — by the setting, which is also the gesture
   * the browser wants the request to come from. */
  rearm(): void {
    this.#declined = false;
    this.sync();
  }

  #request(): void {
    let asked: unknown;
    try {
      // Adjusted movement on purpose: the drawn cursor has to travel the
      // way the desktop's does, acceleration and all, or it will feel like
      // a different mouse than the one the player owns.
      asked = this.#root.requestPointerLock();
    } catch {
      // A refusal thrown rather than returned. It still has to arm, or the
      // capture is over before the player has done anything: this is the
      // path a launch into an already-full screen takes, where the request
      // goes out with no gesture behind it and the answer is always no.
      this.#arm();
      return;
    }
    // Chromium rejects a promise; Safari returns nothing and reports the
    // refusal through pointerlockerror instead. Both roads lead to #arm.
    if (asked instanceof Promise) void asked.catch(() => this.#arm());
  }

  /** Ask again on the next thing the browser would call a gesture. */
  #arm(): void {
    if (this.#disarm !== null || this.#on) return;
    this.#disarm = onGesture(this.#doc.defaultView ?? window, () => {
      this.#disarm?.();
      this.#disarm = null;
      this.sync();
    });
  }

  /** The lock changed hands, in either direction and for any reason. */
  #lockChanged(): void {
    const locked = this.#doc.pointerLockElement === this.#root;
    if (locked === this.#on) return;
    this.#on = locked;
    if (locked) {
      this.#disarm?.();
      this.#disarm = null;
      this.#settling = true;
      this.#fast = false;
      this.#measure();
      this.#mirror();
      // Painted here rather than left to the first hover pass, which only
      // repaints when the shape under the cursor changes: without this the
      // very first frame of a capture draws nothing at all.
      this.#shape = null;
      this.#draw('default');
      this.#cursor.style.display = 'block';
      this.#promote();
      this.#hover();
    } else if (immersive(this.#doc)) {
      // Released without us asking, and the two reasons want opposite
      // answers. With the page still focused it was Esc or the browser's
      // own control — the player asking for their cursor back, and they
      // do not get dragged into another lock on their next click. Without
      // focus it was the platform: every engine drops the lock when the
      // window goes to the background, and a player who came back from
      // another app did not mean to give anything up, so the capture
      // waits for the gesture that returns and takes itself up again.
      if (this.#doc.hasFocus()) this.#declined = true;
      else this.#arm();
      this.#lapse();
    } else {
      this.#lapse();
    }
  }

  /** Put everything the drawn cursor was holding back down: the hover it
   * was standing in (a tooltip left up would never come down again), the
   * press it was in the middle of, the sprite itself. */
  #lapse(): void {
    this.#unschedule();
    this.#pending = null;
    this.#owedX = 0;
    this.#owedY = 0;
    this.#cancelHeld();
    this.#slider = null;
    this.#thumb = null;
    this.#onBar = false;
    this.#repeat.stop();
    this.#pressed = [];
    this.#cross([], null);
    this.#interest.clear();
    this.#cursor.style.display = 'none';
    try {
      this.#cursor.hidePopover();
    } catch {
      /* never shown */
    }
  }

  /**
   * End the press under way, the way the platform ends one it takes away: a
   * pointercancel, then the capture going. Esc with a button down releases
   * the lock mid-drag, and the release never reaches the page, so whoever
   * held the press (a selection band, a building being turned, the
   * middle-drag pan) would wait for a pointerup that is not coming and
   * ignore the next press as a second button.
   */
  #cancelHeld(): void {
    const el = this.#held;
    this.#held = null;
    if (el === null) return;
    const init: PointerEventInit = {
      bubbles: true,
      composed: true,
      pointerId: this.#heldId,
      pointerType: 'mouse',
      isPrimary: true,
      clientX: this.#x,
      clientY: this.#y,
      view: this.#doc.defaultView,
    };
    el.dispatchEvent(new PointerEvent('pointercancel', init));
    el.dispatchEvent(new PointerEvent('lostpointercapture', init));
  }

  /** Drop both pending collections of the owed move. */
  #unschedule(): void {
    const view = this.#doc.defaultView ?? window;
    if (this.#frame !== null) {
      view.cancelAnimationFrame(this.#frame);
      this.#frame = null;
    }
    if (this.#timer !== null) {
      view.clearTimeout(this.#timer);
      this.#timer = null;
    }
  }

  /** Back to the front of the top layer, above whatever just joined it.
   * Two attempts rather than one: hiding a popover that is not showing
   * throws, and that throw must not take the showing with it. */
  #promote(): void {
    try {
      this.#cursor.hidePopover();
    } catch {
      /* was not up */
    }
    try {
      this.#cursor.showPopover();
    } catch {
      // No popover here: the z-index still puts the cursor above
      // everything except the top layer a tooltip rides in.
    }
  }

  // --- The event plumbing ------------------------------------------------

  #onEaten = (e: Event): void => {
    if (this.#on && e.isTrusted) e.stopImmediatePropagation();
  };

  /**
   * The low-latency half of a move: advance the position, move the sprite,
   * and nothing else. No hit test, no dispatch, no class work — this
   * handler is on the path between the player's hand and the next frame,
   * and everything it does is one compositor-only transform.
   */
  #onFast = (e: Event): void => {
    if (!this.#on || !e.isTrusted || !ours(e)) return;
    e.stopImmediatePropagation();
    this.#fast = true;
    this.#step((e as PointerEvent).movementX, (e as PointerEvent).movementY);
  };

  #onRaw = (e: Event): void => {
    if (!this.#on || !e.isTrusted || !ours(e)) return;
    // Ours now: nothing downstream may see the version with the lock
    // target's meaningless position on it.
    e.stopImmediatePropagation();
    this.#relay(e as MouseEvent);
  };

  #relay(raw: MouseEvent): void {
    // Everything that is not a move happens where the move already has:
    // a press arriving before the frame's move went out would land on last
    // frame's hover, and a click would resolve against it.
    if (raw.type !== 'pointermove' && raw.type !== 'mousemove') this.#flush();
    switch (raw.type) {
      case 'pointermove': {
        // Where the cursor is has already been settled by the raw stream
        // wherever the engine has one; what is left is the half that costs
        // something, and it is owed to the next frame rather than done
        // here. Movement accumulates so nothing is lost by the wait.
        if (!this.#fast) this.#step(raw.movementX, raw.movementY);
        this.#owe(raw);
        break;
      }
      case 'mousemove':
        // The compatibility twin of the event above, carrying the same
        // motion; the flush emits both from the one template.
        break;
      case 'pointerdown': {
        const target = this.#aim();
        // Cleared before the press rather than after it: a listener that
        // takes the pointer does so through capturePointer, which writes
        // straight to #held, and reading the answer back afterwards must
        // not overwrite what the press itself just asked for.
        this.#held = null;
        this.#send(raw, 'pointerdown', target);
        // Whoever took the pointer during that press keeps it until the
        // release, exactly as the platform would have given it to them —
        // the rig's middle-drag pan asks for this, and without it the pan
        // would stall the moment the cursor crossed a HUD strip.
        if (this.#held === null && target !== null && held(target, raw)) {
          this.#held = target;
          this.#heldId = (raw as PointerEvent).pointerId;
        }
        break;
      }
      case 'pointerup': {
        const target = this.#held ?? this.#aim();
        const wasHeld = this.#held !== null;
        this.#held = null;
        this.#send(raw, 'pointerup', target);
        // A held press crossed nothing (see #hover), so the cursor may have
        // been dragged well away from what it last hovered. Catch up now,
        // not on a move that may not come.
        if (wasHeld && this.#on) this.#hover();
        break;
      }
      case 'mousedown': {
        const target = this.#aim();
        this.#pressed = this.#chain.slice();
        this.#send(raw, 'mousedown', target);
        // A press on a scrollbar moves no focus, as with the real mouse.
        const onBar = this.#scrollbar(target, raw);
        if (raw.button === 0) this.#onBar = onBar;
        if (!onBar) this.#focus(target);
        this.#grip(target, raw);
        break;
      }
      case 'mouseup': {
        this.#send(raw, 'mouseup', this.#held ?? this.#aim());
        this.#slide(raw, true);
        this.#slider = null;
        if (raw.button === 0) this.#repeat.stop();
        if (raw.button === 0 && this.#thumb !== null) {
          // The bar held the pointer for the drag; catch the hover up.
          this.#thumb = null;
          if (this.#on) this.#hover();
        }
        break;
      }
      case 'click':
      case 'auxclick':
      case 'dblclick': {
        if (raw.button === 0 && this.#onBar) break;
        // A click belongs to the nearest ancestor of both ends of the
        // press, which is the DOM's own rule and the reason a button
        // pressed on its label and released on its border still fires.
        const target =
          commonAncestor(this.#pressed, this.#chain) ?? this.#aim();
        this.#send(raw, raw.type, target);
        break;
      }
      case 'contextmenu':
        this.#send(raw, raw.type, this.#aim());
        break;
      case 'wheel': {
        // A listener under the drawn cursor may take the wheel (the camera
        // does over the map, Ctrl or not), and #send has then cancelled the
        // real one. Otherwise Ctrl with the wheel is the browser's zoom,
        // left to it. Any other wheel the browser would scroll at the real
        // cursor, frozen wherever the lock began, so it never may: what
        // scrolls is what the drawn cursor is over.
        const unclaimed = this.#send(raw, raw.type, this.#aim());
        if (raw.ctrlKey) break;
        raw.preventDefault();
        if (unclaimed) scrollFor(this.#chain, raw as WheelEvent);
        break;
      }
    }
  }

  /**
   * Put the move on the tab, and let the next frame collect it.
   *
   * The frame is where this work belongs, and not only to spread it out.
   * The hit test forces layout, and forcing it from the input handler
   * forces it twice: once for us, and again for the frame proper after the
   * HUD has mutated behind us. Asked for here, our callback lands after
   * the renderer's — its next-frame callback was registered at the end of
   * the last one, before this event existed — so the layout we force is
   * the one the frame was going to do anyway.
   *
   * The timer beside it is the watchdog, for the frame that does not come.
   */
  #owe(raw: MouseEvent): void {
    this.#pending = raw;
    this.#schedule();
  }

  /** Ask the next frame — or the watchdog, if none comes — to flush. */
  #schedule(): void {
    if (this.#frame !== null) return;
    const view = this.#doc.defaultView ?? window;
    this.#frame = view.requestAnimationFrame(() => {
      this.#frame = null;
      this.#flush();
    });
    this.#timer ??= view.setTimeout(() => {
      this.#timer = null;
      this.#flush();
    }, STALL_MS);
  }

  /**
   * Pay it: one hit test, and one move of each kind carrying everything
   * that has arrived since the last frame. The template is the last real
   * event, which is only read for its modifier keys and buttons — the
   * position and the travel are ours.
   */
  #flush(): void {
    this.#unschedule();
    const template = this.#pending;
    if (template === null) return;
    this.#pending = null;
    const travel = {x: this.#owedX, y: this.#owedY};
    this.#owedX = 0;
    this.#owedY = 0;
    this.#hover();
    const target = this.#held ?? this.#aim();
    this.#send(template, 'pointermove', target, travel);
    this.#send(template, 'mousemove', target, travel);
    this.#drag();
  }

  /** Where the drawn cursor points, refreshed only when it has moved. */
  #aim(): Element | null {
    return this.#chain[0] ?? null;
  }

  /** Move the cursor and draw it there. Called from both streams, so the
   * lock's one bogus opening movement is dropped here rather than at
   * either call site. */
  #step(dx: number, dy: number): void {
    if (this.#settling) {
      this.#settling = false;
      return;
    }
    const travelX = dx / this.#gain;
    const travelY = dy / this.#gain;
    this.#x = slide(this.#x, travelX, this.#w);
    this.#y = slide(this.#y, travelY, this.#h);
    // Summed here, where the travel is applied, rather than read back off
    // the pointermove that arrives beside it. The position rides the raw
    // stream, and summing a second engine account of the same gesture for
    // the relay would leave the rig's middle-drag pan free to disagree with
    // the cursor that is dragging it. (Travel past the window's edge still
    // counts: the cursor stops there, the hand has not, and a pan that
    // stalled at the edge would be a worse answer than one that follows.)
    this.#owedX += travelX;
    this.#owedY += travelY;
    this.#place();
  }

  /** A window that shrank under the cursor leaves it outside: bring it back
   * in, and say what it now stands over. */
  #resized(): void {
    this.#measure();
    this.#x = slide(this.#x, 0, this.#w);
    this.#y = slide(this.#y, 0, this.#h);
    if (!this.#on) return;
    this.#place();
    this.#hover();
  }

  /** The window's size, taken once rather than per move. */
  #measure(): void {
    const view = this.#doc.defaultView ?? window;
    this.#w = view.innerWidth;
    this.#h = view.innerHeight;
  }

  /**
   * Learn what the engine's movement numbers are worth here, from the one
   * situation where both answers are visible at once: an unlocked mouse,
   * whose clientX travel is the desktop's own accelerated cursor and whose
   * movementX is what the lock will report for the same motion.
   *
   * The player's tracking speed and acceleration are already inside both,
   * which is the point — the drawn cursor is driven by exactly the numbers
   * the real one is, so it inherits their mouse settings whole rather than
   * imposing a sensitivity of ours. What the ratio catches is the unit
   * mismatch underneath: an engine that measures movement in device pixels
   * while clientX counts CSS pixels would send the cursor across a Retina
   * screen at twice the speed the same hand movement gives every other
   * application. Chrome does not — measured at exactly 1.000 on macOS at
   * devicePixelRatio 2, slow sweeps and fast alike — so on the machine
   * this was written for the correction is a no-op, and is kept only as a
   * floor under the engine that gets it wrong.
   *
   * Measured over accumulated travel rather than per event (a single
   * event's numbers are too small and too rounded to divide), from samples
   * small enough to be real motion — a warp, or a cursor held against the
   * side of the screen while the mouse keeps moving, would report travel
   * that never happened — and clamped, because a wrong correction is worse
   * than none.
   */
  #calibrate(e: PointerEvent): void {
    if (this.#travelled > 400) return; // settled; the answer will not change
    const dx = e.clientX - this.#x;
    const dy = e.clientY - this.#y;
    const travel = Math.hypot(dx, dy);
    const reported = Math.hypot(e.movementX, e.movementY);
    if (travel < 1 || travel > 200 || reported < 1 || reported > 800) return;
    this.#travelled += travel;
    this.#reported += reported;
    if (this.#travelled < 40) return;
    const ratio = this.#reported / this.#travelled;
    // Anything near 1 is 1. Chrome 151 on macOS at devicePixelRatio 2
    // measures 1.000 flat — the movement numbers are CSS pixels, the
    // mismatch this guards against is not there, and the correction has
    // nothing to do. Left in for the engine that does report device
    // pixels, but snapped rather than applied, because a measurement that
    // drifts a few percent off unity would otherwise cost the player a few
    // percent of their mouse for no reason at all.
    this.#gain =
      Math.abs(ratio - 1) < 0.1 ? 1 : Math.min(Math.max(ratio, 0.25), 4);
  }

  #place(): void {
    const [hx, hy] = cursorArt(this.#shape ?? 'default').hot;
    // translate3d, not translate: the z keeps the sprite on its own
    // compositor layer, so moving it is a composite rather than a paint.
    this.#cursor.style.transform = `translate3d(${this.#x - hx}px, ${this.#y - hy}px, 0)`;
  }

  /** Recompute what the cursor is over, and tell the page about it in the
   * events a real crossing would have produced. */
  #hover(): void {
    // A panel that mounted since the last pass brought its own stylesheet
    // with its own hover rules. Cheap to notice, and this is the moment it
    // matters — the hover about to be handed out is the first that could
    // want them.
    if (this.#doc.styleSheets.length !== this.#sheetCount) this.#mirror();
    // A captured pointer crosses nothing, and a dragged thumb holds it too.
    if (this.#held !== null || this.#thumb !== null) return;
    const under = this.#doc.elementFromPoint(this.#x, this.#y);
    if (under === this.#aim()) return;
    this.#cross(chainOf(under), under);
  }

  /** Step the hover from the chain we are standing in to `next`. */
  #cross(next: Element[], under: Element | null): void {
    const prev = this.#chain;
    const from = prev[0] ?? null;
    const {left, entered} = boundary(prev, next);
    this.#chain = next;
    for (const el of left) el.classList.remove(VHOVER);
    for (const el of entered) el.classList.add(VHOVER);
    this.#interest.point(next);
    if (from !== null) {
      this.#boundary('pointerout', from, under, true);
      this.#boundary('mouseout', from, under, true);
      for (const el of left) {
        this.#boundary('pointerleave', el, under, false);
        this.#boundary('mouseleave', el, under, false);
      }
    }
    if (under !== null) {
      this.#boundary('pointerover', under, from, true);
      this.#boundary('mouseover', under, from, true);
      for (const el of entered) {
        this.#boundary('pointerenter', el, from, false);
        this.#boundary('mouseenter', el, from, false);
      }
    }
    // The whole chain, not just the innermost: a cursor is inherited, so a
    // parent's class or a button going disabled changes it as surely.
    this.#watch.disconnect();
    for (const el of next) {
      this.#watch.observe(el, {
        attributes: true,
        attributeFilter: ['class', 'data-cursor', 'disabled', 'aria-disabled'],
      });
    }
    this.#reshape();
  }

  /** Draw what the element under the cursor asks for. */
  #reshape(): void {
    if (this.#on) this.#draw(shapeAt(this.#aim()));
  }

  #draw(shape: CursorName): void {
    if (shape === this.#shape) return;
    this.#shape = shape;
    this.#cursor.innerHTML = cursorArt(shape).svg;
    this.#place();
  }

  #boundary(
    type: string,
    target: Element,
    related: Element | null,
    bubbles: boolean,
  ): void {
    const init: PointerEventInit = {
      bubbles,
      cancelable: false,
      composed: true,
      clientX: this.#x,
      clientY: this.#y,
      relatedTarget: related,
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      view: this.#doc.defaultView,
    };
    target.dispatchEvent(
      type.startsWith('pointer')
        ? new PointerEvent(type, init)
        : new MouseEvent(type, init),
    );
  }

  /**
   * The same event, aimed where the player is looking. A refusal travels
   * back the other way: the real event is still live and still cancelable
   * at this point, and the wheel over the map is the one that needs it —
   * unprevented, the browser zooms the page instead of the camera. False
   * when nobody heard it or a listener refused it.
   */
  #send(
    raw: MouseEvent,
    type: string,
    target: Element | null,
    travel?: {x: number; y: number},
  ): boolean {
    if (target === null) return false;
    const init: PointerEventInit & WheelEventInit = {
      bubbles: true,
      cancelable: raw.cancelable,
      composed: true,
      view: this.#doc.defaultView,
      detail: raw.detail,
      clientX: this.#x,
      clientY: this.#y,
      screenX: this.#x + (this.#doc.defaultView?.screenX ?? 0),
      screenY: this.#y + (this.#doc.defaultView?.screenY ?? 0),
      button: raw.button,
      buttons: raw.buttons,
      ctrlKey: raw.ctrlKey,
      shiftKey: raw.shiftKey,
      altKey: raw.altKey,
      metaKey: raw.metaKey,
      // In the same units as the position above, which is not the units
      // the engine reported them in: the rig's middle-drag pans by
      // movementX, and a drag that travelled a different distance from the
      // cursor dragging it would slide the map out from under the hand.
      // `travel` arrives already converted — it is the sum of what the
      // cursor moved — so only a lone event's own numbers need the gain.
      movementX: travel?.x ?? raw.movementX / this.#gain,
      movementY: travel?.y ?? raw.movementY / this.#gain,
      pointerId: raw instanceof PointerEvent ? raw.pointerId : 1,
      pointerType: 'mouse',
      isPrimary: true,
    };
    let event: Event;
    if (raw instanceof WheelEvent) {
      event = new WheelEvent(type, {
        ...init,
        deltaX: raw.deltaX,
        deltaY: raw.deltaY,
        deltaZ: raw.deltaZ,
        deltaMode: raw.deltaMode,
      });
    } else if (type.startsWith('pointer')) {
      event = new PointerEvent(type, init);
    } else {
      event = new MouseEvent(type, init);
    }
    if (target.dispatchEvent(event)) return true;
    raw.preventDefault();
    return false;
  }

  /** What a real press does to focus, which a synthetic one does not: the
   * control under the cursor takes it, and a press on the map takes it off
   * whatever was holding it. */
  #focus(target: Element | null): void {
    const focusable = target?.closest<HTMLElement>(
      'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
    );
    if (focusable) focusable.focus();
    else if (this.#doc.activeElement instanceof HTMLElement)
      this.#doc.activeElement.blur();
  }

  /** Range inputs are dragged by the engine, not by their events, and the
   * engine will not do it for a synthetic press. The match has exactly one
   * — the menu's volume slider — so it is driven from here instead. */
  #grip(target: Element | null, raw: MouseEvent): void {
    const input =
      target?.closest<HTMLInputElement>('input[type="range"]') ?? null;
    this.#slider =
      input !== null && !input.disabled && raw.button === 0 ? input : null;
    this.#slide(raw, false);
  }

  #drag(): void {
    if (this.#slider !== null) this.#slide(null, false);
    const thumb = this.#thumb;
    if (thumb !== null)
      dragThumb(thumb, thumb.axis === 'y' ? this.#y : this.#x);
  }

  /** A scrollbar is the engine's too, and a synthetic press does not move
   * it either: its arrows, track and thumb are worked from here (see
   * lockedDefaults.ts, pressScrollbar). The element under the cursor is
   * the scroller itself; whether the press is on its bar is geometry. */
  #scrollbar(target: Element | null, raw: MouseEvent): boolean {
    // Another button leaves a held bar alone.
    if (raw.button !== 0) return false;
    this.#thumb = null;
    this.#repeat.stop();
    if (target === null) return false;
    const pressed = pressScrollbar(target, this.#x, this.#y);
    if (pressed?.kind === 'thumb') this.#thumb = pressed.drag;
    else if (pressed?.kind === 'step') {
      repeatPress(this.#repeat, pressed, () => ({x: this.#x, y: this.#y}));
    }
    return pressed !== null;
  }

  #slide(raw: MouseEvent | null, settle: boolean): void {
    const input = this.#slider;
    if (input === null) return;
    if (raw !== null && raw.button !== 0 && !settle) return;
    const box = input.getBoundingClientRect();
    if (box.width <= 0) return;
    const min = Number(input.min === '' ? 0 : input.min);
    const max = Number(input.max === '' ? 100 : input.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return;
    // Horizontal only: a vertical range is a writing-mode away and this
    // game has none.
    const along = Math.min(Math.max((this.#x - box.left) / box.width, 0), 1);
    const raw01 = min + along * (max - min);
    const step =
      input.step === 'any' ? 0 : Number(input.step === '' ? 1 : input.step);
    const value =
      step > 0 ? min + Math.round((raw01 - min) / step) * step : raw01;
    const next = String(Math.min(Math.max(value, min), max));
    if (next !== input.value) {
      input.value = next;
      input.dispatchEvent(new Event('input', {bubbles: true}));
    }
    if (settle) input.dispatchEvent(new Event('change', {bubbles: true}));
  }

  // --- Hover, mirrored ---------------------------------------------------

  /**
   * Copy every `:hover` rule in the document onto `.vhover`, so the class
   * this module hangs on the hovered chain styles it the way the browser's
   * own state would have. New sheets only; the ones already copied are
   * remembered, and the copy is re-appended last so a tie between two
   * equally specific rules goes to ours.
   */
  #mirror(): void {
    this.#sheetCount = this.#doc.styleSheets.length;
    const out: string[] = [];
    for (const sheet of this.#doc.styleSheets) {
      if (sheet === this.#sheet.sheet || this.#mirrored.has(sheet)) continue;
      this.#mirrored.add(sheet);
      let rules: CSSRuleList;
      try {
        rules = sheet.cssRules;
      } catch {
        continue; // another origin's; not ours to read
      }
      out.push(mirrorRules(rules as Iterable<RuleLike>));
    }
    const added = out.join('\n');
    if (added.trim() === '') return;
    this.#sheet.textContent = (this.#sheet.textContent ?? '') + added;
    this.#doc.body.appendChild(this.#sheet);
  }

  dispose(): void {
    if (this.#on) this.#doc.exitPointerLock();
    this.#disarm?.();
    this.#off.abort();
    this.#watch.disconnect();
    this.#lapse();
    this.#cursor.remove();
    this.#sheet.remove();
    this.#on = false;
  }
}

/**
 * Is an event of this shape the locked mouse's? Two things reach these
 * listeners that look like it and are not.
 *
 * A touch or a pen carries coordinates of its own and must keep them: a
 * laptop screen is still a screen while a mouse is locked. `pointerType`
 * is null here for the plain MouseEvents (mousemove, mouseup, wheel),
 * which have no device to name and are always the mouse's.
 *
 * An activation from the keyboard — Enter or Space on a focused button —
 * arrives as a click with no pointer behind it, and re-aiming that at the
 * drawn cursor would send it wherever the cursor happens to be rather than
 * to the button the player focused. `detail` separates the two: zero for
 * an activation, a click count for a press.
 *
 * The test is spelled as "everything but those two" rather than as
 * `pointerType === 'mouse'`, and that is the whole point of it. A locked
 * pointer has no position, and Chromium fires its click as a PointerEvent
 * with the pointerType left blank — so asking for 'mouse' relayed every
 * press and dropped every click. The clicks went on to the lock target
 * with the position the cursor had when it was captured, which is `html`
 * and a coordinate from minutes ago: nothing in the HUD was ever under
 * them, and the whole interface went dead while still lighting up under
 * the drawn cursor. Anything that changes this line wants a look at that
 * failure first.
 */
export function relayable(
  type: string,
  pointerType: string | null,
  detail: number,
): boolean {
  if (pointerType === 'touch' || pointerType === 'pen') return false;
  const activation =
    type === 'click' || type === 'auxclick' || type === 'dblclick';
  return !activation || detail !== 0;
}

/** The same question, asked of a real event. */
function ours(e: Event): boolean {
  const pointerType = e instanceof PointerEvent ? e.pointerType : null;
  return relayable(e.type, pointerType, (e as MouseEvent).detail);
}

/** Did a listener claim the pointer for the rest of this press? */
function held(target: Element, raw: MouseEvent): boolean {
  const id = raw instanceof PointerEvent ? raw.pointerId : 1;
  try {
    return target.hasPointerCapture(id);
  } catch {
    return false;
  }
}

/** As much of a CSSRule as the mirror reads: a style rule (selectorText,
 * style, and the rules nested in it), a conditional group (conditionText,
 * and `media` or `containerName` to tell the at-rules apart), or the
 * declarations that follow a nested rule (style alone). */
export interface RuleLike {
  readonly selectorText?: string;
  readonly style?: {readonly cssText: string};
  readonly cssRules?: Iterable<RuleLike>;
  readonly conditionText?: string;
  readonly media?: unknown;
  readonly containerName?: unknown;
}

/**
 * Every hover rule in `rules`, rewritten onto `.vhover`, with the
 * conditions and the parent rules it sits under kept around it. The
 * stylesheets nest (`button { &:hover { … } }`), and a nested rule's
 * selector means something only inside its parent, so a parent is
 * re-emitted as a wrapper — its selector without its declarations — around
 * whatever hovers inside it, and native nesting resolves the rest.
 *
 * `forced` is a rule under a hovering ancestor: `.row:hover { .icon {…} }`
 * styles the icon only while the row is hovered, so once the row is
 * rewritten everything inside it is copied whole.
 */
export function mirrorRules(rules: Iterable<RuleLike>, forced = false): string {
  let out = '';
  for (const rule of rules) {
    if (rule.selectorText !== undefined) {
      out += mirrorStyle(rule, rule.selectorText, forced);
    } else if (rule.conditionText !== undefined && rule.cssRules) {
      const inner = mirrorRules(rule.cssRules, forced);
      if (inner === '') continue;
      const at =
        rule.media !== undefined
          ? '@media'
          : rule.containerName !== undefined
            ? '@container'
            : '@supports';
      out += `${at} ${rule.conditionText}{${inner}}`;
    } else if (forced && rule.style !== undefined) {
      out += rule.style.cssText;
    }
  }
  return out;
}

function mirrorStyle(
  rule: RuleLike,
  selector: string,
  forced: boolean,
): string {
  const own = rule.style?.cssText ?? '';
  const nested = (copy: boolean): string =>
    rule.cssRules ? mirrorRules(rule.cssRules, copy) : '';
  if (forced) {
    return `${selector.replaceAll(':hover', `.${VHOVER}`)}{${own}${nested(true)}}`;
  }
  let out = '';
  const alias = hoverAlias(selector);
  if (alias !== null) out += `${alias}{${own}${nested(true)}}`;
  // The branches that do not hover still wrap whatever hovers inside them.
  const resting = splitList(selector).filter(b => !b.includes(':hover'));
  if (resting.length > 0) {
    const inner = nested(false);
    if (inner !== '') out += `${resting.join(', ')}{${inner}}`;
  }
  return out;
}

// --- Where it applies -----------------------------------------------------

/**
 * Is taking the pointer on the table at all? A fine pointer and an engine
 * that can lock one. A finger has nothing to capture, and the guards also
 * let this module be imported where there is no window at all.
 */
function capturable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return false;
  if (!('requestPointerLock' in document.documentElement)) return false;
  return window.matchMedia?.('(any-pointer: fine)').matches ?? false;
}

let live: MouseCapture | null = null;

/**
 * Take the pointer for the length of a gesture: aim everything that
 * follows at `el`, wherever the pointer wanders, until the button comes
 * back up.
 *
 * `Element.setPointerCapture` is the platform's own answer, and it cannot
 * be the only one here. Blink throws InvalidStateError from it for as long
 * as a pointer lock is engaged — whoever asks, and whether the event is
 * the browser's or one of ours — so every drag that reached for a capture
 * lost the rest of its handler to the throw the moment full screen started
 * capturing the mouse. The selection band was the visible half of that:
 * `display = 'block'` sits on the line after the capture, so the lasso
 * stopped being drawn while the selection it made went on working.
 *
 * Locked, the capture is this module's to keep — #held is the same
 * redirection by hand, and the relay already aims a held gesture's moves
 * and its release at the holder. Unlocked, the platform still does it, and
 * a refusal is swallowed: a capture is what a drag would like, never what
 * it needs, and no drag should end because one was declined.
 */
export function capturePointer(el: Element, e: PointerEvent): void {
  // A finger or a pen on the same machine keeps its own coordinates and is
  // none of this module's business (see `relayable`), so it is left to ask
  // the platform even while the mouse is ours.
  if (
    live?.engaged === true &&
    e.pointerType !== 'touch' &&
    e.pointerType !== 'pen'
  ) {
    live.hold(el, e.pointerId);
    return;
  }
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    /* no capture to be had; the gesture goes on without one */
  }
}

/**
/**
 * Whether `el` has the pointer for the rest of this press: the platform's
 * capture, or the one capturePointer keeps by hand while the mouse is
 * locked.
 */
export function pointerHeld(el: Element, e: PointerEvent): boolean {
  if (live?.engaged === true && live.holding(el)) return true;
  return el.hasPointerCapture(e.pointerId);
}

/** The setting changed: take the pointer or give it back. Called from the
 * change itself, which is the gesture a lock has to be asked for from. */
export function syncMouseCapture(): void {
  live?.rearm();
}

/**
 * Wire capture up for a match; the returned function takes it all down
 * again. One at a time — the second install would be a second drawn cursor
 * fighting the first for the same lock.
 */
export function installMouseCapture(doc: Document = document): () => void {
  live?.dispose();
  const capture = new MouseCapture(doc);
  live = capture;
  capture.sync();
  return () => {
    if (live === capture) live = null;
    capture.dispose();
  };
}
