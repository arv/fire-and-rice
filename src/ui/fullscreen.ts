/**
 * Full screen: the shortcut that toggles it, the touch that enters it on a
 * phone, and what Esc means inside it.
 *
 * A browser grants it only from a click or a keypress, and a reload drops it.
 * Screens change in place (app/router.ts), so it lasts from the menu into a
 * match and back. The whole document goes full screen: the HUD and the menu
 * sit beside the canvas, and would be left behind by a full-screen canvas.
 */
import {typingInto} from '../input/typing';

/** The shortcut as a button spells it. Change it with the test below. */
export const FULLSCREEN_SHORTCUT = 'Alt+Enter';

/** Alt+Enter, which is Option+Return on a Mac. No other modifier: AltGr
 * arrives as Ctrl+Alt, and is somebody typing. */
export function isFullscreenShortcut(e: KeyboardEvent): boolean {
  const enter =
    e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter';
  return enter && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

/** Safari 26.4 and Firefox 151 let the page have Esc only if the request asks
 * for it. Holding Esc still leaves, and other browsers ignore this. */
const REQUEST: FullscreenOptions & {keyboardLock: 'browser'} = {
  keyboardLock: 'browser',
};

/** The lock a phone's browser has, which TypeScript's DOM types leave out. */
interface OrientationLock {
  lock?: (orientation: 'landscape') => Promise<void>;
}

/**
 * Hold a phone sideways, which the game is laid out for. A browser holds it
 * only in full screen, and lets go when full screen is left. A desktop
 * refuses and Safari on an iPhone has no such lock: neither is news, and the
 * screen is then as the hand holds it.
 */
function holdLandscape(doc: Document): void {
  const orientation: OrientationLock | undefined =
    doc.defaultView?.screen.orientation;
  orientation?.lock?.('landscape').catch(() => {});
}

function refused(err: unknown): void {
  console.warn('[fullscreen] refused:', err);
}

/** Settles once the browser has answered, whatever it said. */
function enterFullscreen(doc: Document): Promise<void> {
  return doc.documentElement
    .requestFullscreen(REQUEST)
    .then(() => holdLandscape(doc))
    .catch(refused);
}

/** Call from a click or a keypress; anywhere else the browser refuses. */
export function toggleFullscreen(doc: Document = document): void {
  if (doc.fullscreenElement) doc.exitFullscreen().catch(refused);
  else void enterFullscreen(doc);
}

export function leaveFullscreen(doc: Document = document): void {
  if (doc.fullscreenElement) toggleFullscreen(doc);
}

/** How many have Esc to themselves: a match, while there is one. */
let escHolders = 0;

/** Chromium's way to ask for Esc, which TypeScript's DOM types leave out. */
interface KeyboardLockNavigator {
  keyboard?: {
    lock?: (keys: string[]) => Promise<void>;
    unlock?: () => void;
  };
}

/**
 * Take Esc for the game until the returned release is called. In full screen
 * the browser would otherwise leave on the very press that should cancel an
 * order. With the key taken, holding Esc is what leaves, and whoever took it
 * has to call leaveFullscreen once a press has nothing else to do. Where the
 * browser cannot lend the key, Esc leaves full screen as it always does.
 */
export function guardEsc(nav: Navigator = navigator): () => void {
  const {keyboard} = nav as Navigator & KeyboardLockNavigator;
  escHolders++;
  // The lock only bites in full screen, so it is safe to take at any time.
  // A refusal leaves the browser's own Esc, so there is nothing to report.
  keyboard?.lock?.(['Escape']).catch(() => {});
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    escHolders--;
    if (escHolders === 0) keyboard?.unlock?.();
  };
}

/**
 * Listen for the shortcut on every screen: the page's boot calls this once.
 * It also answers Esc where no match holds it, since the request above takes
 * the key from the menu and the editor too. Returns the unbind.
 */
export function bindFullscreenKeys(
  target: EventTarget,
  doc: Document,
): () => void {
  const onKey = (event: Event): void => {
    const e = event as KeyboardEvent;
    if (e.key === 'Escape' || e.code === 'Escape') {
      if (!doc.fullscreenElement) return;
      // A browser may still leave on Esc unless the page says no.
      e.preventDefault();
      if (escHolders === 0 && !e.isComposing) leaveFullscreen(doc);
      return;
    }
    if (!isFullscreenShortcut(e) || typingInto(e.target)) return;
    // Where the page cannot go full screen, the keys are not ours.
    if (!doc.fullscreenEnabled) return;
    // Or a focused button would be pressed too.
    e.preventDefault();
    if (!e.repeat) toggleFullscreen(doc);
  };
  target.addEventListener('keydown', onKey);
  return () => target.removeEventListener('keydown', onKey);
}

/**
 * A phone or a tablet plays full screen, always (Erik, 2026-12-05): its
 * browser's bars take a fifth of a small screen, and only a full screen can
 * be held sideways. The browser grants it only to a touch, so the page fills
 * the screen as the first finger is lifted, wherever that is, and again
 * should the screen have been left. `finger` says whether a finger is what
 * the page is pointed at with (ui/screen.ts). An installed app is full
 * screen already, and Safari on an iPhone cannot go full screen at all.
 * Returns the unbind.
 */
export function bindFullscreenTouch(
  target: EventTarget,
  doc: Document,
  finger: () => boolean,
): () => void {
  // Two fingers leave the map together, and the browser is asked once.
  let asking = false;
  const onLift = (): void => {
    if (asking || !finger()) return;
    if (!doc.fullscreenEnabled || doc.fullscreenElement) return;
    if (doc.defaultView?.matchMedia('(display-mode: fullscreen)').matches) {
      return;
    }
    asking = true;
    void enterFullscreen(doc).then(() => {
      asking = false;
    });
  };
  // Captured, as the map keeps its touches to itself.
  const capture = {capture: true};
  target.addEventListener('pointerup', onLift, capture);
  return () => target.removeEventListener('pointerup', onLift, capture);
}
