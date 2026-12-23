/**
 * Who has the pointer during a drag. The browser does, unless the mouse is
 * locked to the game: then whatever locked it holds the pointer instead, and
 * says so here. Anything that drags asks here, and need not know which.
 */

/** What keeps the pointer while the browser will not. */
export interface PointerHolder {
  /** The mouse is locked just now. */
  readonly engaged: boolean;
  hold(el: Element, pointerId: number): void;
  holding(el: Element): boolean;
  /** Take the lock or give it up, as the setting now says. */
  rearm(): void;
}

let holder: PointerHolder | null = null;

// A hot swap would forget the holder while the mouse is still locked to it.
if (import.meta.hot) {
  import.meta.hot.accept(() => import.meta.hot?.invalidate());
}

export function holdPointersWith(next: PointerHolder | null): void {
  holder = next;
}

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
 * Locked, the capture is the holder's to keep (input/mouseCapture.ts), which
 * aims a held gesture's moves and its release at `el` by hand. Unlocked, the
 * platform still does it, and a refusal is swallowed: a capture is what a
 * drag would like, never what it needs, and no drag should end because one
 * was declined.
 */
export function capturePointer(el: Element, e: PointerEvent): void {
  // A finger or a pen on the same machine keeps its own coordinates and is
  // none of the holder's business (see `relayable` there), so it is left to
  // ask the platform even while the mouse is ours.
  if (
    holder?.engaged === true &&
    e.pointerType !== 'touch' &&
    e.pointerType !== 'pen'
  ) {
    holder.hold(el, e.pointerId);
    return;
  }
  try {
    el.setPointerCapture(e.pointerId);
  } catch {
    /* no capture to be had; the gesture goes on without one */
  }
}

/**
 * Whether `el` has the pointer for the rest of this press: the platform's
 * capture, or the one capturePointer keeps by hand while the mouse is
 * locked.
 */
export function pointerHeld(el: Element, e: PointerEvent): boolean {
  if (holder?.engaged === true && holder.holding(el)) return true;
  return el.hasPointerCapture(e.pointerId);
}

/** The setting changed: take the pointer or give it back. Called from the
 * change itself, which is the gesture a lock has to be asked for from. */
export function syncMouseCapture(): void {
  holder?.rearm();
}
