/**
 * Edge scrolling: the map follows the pointer as it nears the screen's edge.
 * It is one of the camera's gestures (viewApi.ts), so the camera owns it.
 *
 * It is on only in full screen. In a window the pointer just leaves, and an
 * edge there is a browser toolbar or another application. The browser's own
 * full-screen state is the switch, however it was entered, as long as it was
 * the Fullscreen API: F11 and the macOS green button do not count.
 *
 * The shape of the ramp is decided by macOS, where a full-screen window does
 * not own its top pixels: touch y=0 and the menu bar slides down over the
 * game, taking the cursor with it. A ramp from nothing at the band's inner
 * side to full speed at the screen's edge would train the player into that
 * gesture every time they scroll north. So this one reaches full speed at
 * EDGE_FULL_PX and stays there: pushing further buys nothing.
 *
 * The game's own top bar lies against that edge too, and a pointer over a
 * panel does not scroll. Its outermost pixels are the exception
 * (EDGE_CLAIM_PX), or there would be no way north at all.
 *
 * When the menu bar comes anyway, the cursor is over it rather than the page: the
 * moves stop and a pointerout arrives with a null relatedTarget. A push
 * therefore outlives the pointer that left through it, for EDGE_LATCH_S:
 * long enough to cover the bar, too short to strand the camera of a player
 * who has gone to another application. The pointer is not locked (the old
 * game's mouse capture was not ported), so the same goes for a pointer that
 * crosses onto a second display.
 */

/** Where the push begins. */
export const EDGE_BAND_PX = 48;
/** Where it is already at full strength, clear of the handful of pixels that
 * summon the menu bar. */
export const EDGE_FULL_PX = 12;
/** How much of the screen's edge stays the map's under a panel that lies
 * against it: the top bar's own padding (hud.css), where it holds nothing
 * to reach for. */
export const EDGE_CLAIM_PX = 6;
/** How long a push survives the pointer that left through it, in seconds. */
export const EDGE_LATCH_S = 1.2;

/** A push in screen space, each component in -1..1: x is right and z is
 * down, the axes the camera pans along. */
export interface EdgePush {
  x: number;
  z: number;
}

/** 1 inside the full-speed zone, 0 at the band's inner side, linear between.
 * A negative distance is a pointer past the edge, which is full speed too. */
function ramp(d: number): number {
  if (d <= EDGE_FULL_PX) return 1;
  if (d >= EDGE_BAND_PX) return 0;
  return (EDGE_BAND_PX - d) / (EDGE_BAND_PX - EDGE_FULL_PX);
}

/**
 * What a pointer at (x, y) in a w×h window asks the camera for, or null for
 * nothing. An axis too small to hold two bands and a middle is quiet: every
 * position would sit in both bands at once.
 */
export function edgePush(
  x: number,
  y: number,
  w: number,
  h: number,
): EdgePush | null {
  const px = w > 2 * EDGE_BAND_PX ? ramp(w - 1 - x) - ramp(x) : 0;
  const pz = h > 2 * EDGE_BAND_PX ? ramp(h - 1 - y) - ramp(y) : 0;
  return px === 0 && pz === 0 ? null : {x: px, z: pz};
}

/** The push in flight, and how long it outlives its pointer. */
export class EdgeScroll {
  #push: EdgePush | null = null;
  /** Null while the pointer is in the window. A cursor resting in the band
   * sends no more moves and must keep scrolling; only one that has gone
   * away is on a timer. */
  #latch: number | null = null;

  /** The pointer is at (x, y) in a w×h window. `blocked` is for when the
   * edge has no claim on the camera. */
  moved(x: number, y: number, w: number, h: number, blocked = false): void {
    this.#push = blocked ? null : edgePush(x, y, w, h);
    this.#latch = null;
  }

  /** The pointer left the window. A push under way carries on for a while;
   * a pointer that was not pushing gains no direction on the way out. */
  left(): void {
    if (this.#push) this.#latch = EDGE_LATCH_S;
  }

  /** Stop now. */
  clear(): void {
    this.#push = null;
    this.#latch = null;
  }

  /** Once a frame, dt in seconds: the push to apply, or null. */
  tick(dt: number): EdgePush | null {
    if (this.#latch !== null) {
      this.#latch -= dt;
      if (this.#latch <= 0) this.clear();
    }
    return this.#push;
  }
}

/** `?edge=window` on a dev server turns edge scrolling on in a window: a real
 * full screen is dropped on every reload and not every browser pane grants
 * one. */
const IN_WINDOW =
  import.meta.env.DEV &&
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).get('edge') === 'window';

/** Safari's older spelling. */
interface PrefixedDocument extends Document {
  webkitFullscreenElement?: Element | null;
}

/**
 * Whether the map follows the pointer right now: in full screen, with a mouse
 * to rest against an edge (a finger drags the map instead). Not a setting of
 * its own: a player who wants it asks for the full screen.
 */
function edgeScrollEnabled(): boolean {
  const doc = document as PrefixedDocument;
  const full =
    (doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null) !== null;
  if (!full && !IN_WINDOW) return false;
  return window.matchMedia?.('(any-pointer: fine)').matches ?? false;
}

/** The panels that lie against the screen's edge, with no gap there for
 * the map to show through. */
const AGAINST_EDGE = '.topbar';

/** A panel or menu, which the player is reaching for rather than scrolling
 * past. #ui itself takes no pointer events, so the gaps between the panels
 * and the screen's edge are still the map's. The top bar leaves no gap: it
 * is a beam from side to side that covers the whole upper band, so the
 * outermost EDGE_CLAIM_PX of it are the map's as well. A pointer resting
 * there is pushing against the screen, not reading the bar. */
function overInterface(e: PointerEvent, w: number, h: number): boolean {
  const el = e.target as {closest?: (selector: string) => unknown} | null;
  if (!el?.closest?.('#ui, #menu')) return false;
  const fromEdge = Math.min(
    e.clientX,
    e.clientY,
    w - 1 - e.clientX,
    h - 1 - e.clientY,
  );
  return fromEdge >= EDGE_CLAIM_PX || !el.closest(AGAINST_EDGE);
}

/**
 * Follow the mouse over the whole page until `signal` aborts. Returns what
 * the camera calls once a frame, with dt in seconds, for the push to apply.
 * `panning` says a drag already has the camera.
 */
export function watchEdges(
  signal: AbortSignal,
  panning: () => boolean,
): (dt: number) => EdgePush | null {
  const edge = new EdgeScroll();
  // On the window, not the canvas: the interface lies inside the bands, and
  // the push has to stop when the pointer is over it. A left-drag selection
  // is not blocked, so that it can be dragged on past the view.
  window.addEventListener(
    'pointermove',
    e => {
      if (
        e.pointerType !== 'mouse' ||
        !document.hasFocus() ||
        !edgeScrollEnabled()
      ) {
        edge.clear();
        return;
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      edge.moved(
        e.clientX,
        e.clientY,
        w,
        h,
        panning() || overInterface(e, w, h),
      );
    },
    {signal},
  );
  // A null relatedTarget is the pointer leaving the window altogether; any
  // other pointerout is a boundary between two of our elements.
  window.addEventListener(
    'pointerout',
    e => {
      if (e.relatedTarget === null) edge.left();
    },
    {signal},
  );
  window.addEventListener('blur', () => edge.clear(), {signal});
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) edge.clear();
    },
    {signal},
  );
  return dt => {
    // Leaving full screen moves no pointer, so ask here too.
    if (!edgeScrollEnabled()) edge.clear();
    return edge.tick(dt);
  };
}
