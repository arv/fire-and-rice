/**
 * Full screen: the shortcut that toggles it, the touch that fills the screen
 * for a phone's match, and what Esc means inside it.
 *
 * A browser grants it only from a click or a keypress, and a reload drops it.
 * Screens change in place (platform/router.ts), so it lasts from the menu into a
 * match and back. The whole document goes full screen: the HUD and the menu
 * sit beside the canvas, and would be left behind by a full-screen canvas.
 */
import {typingInto} from '../platform/typing';

/** The shortcut, written as on a PC; keys.ts spells it for the player's
 * keyboard. Change it with the test below. */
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

/**
 * Settles once the browser has answered, whatever it said.
 *
 * The browser closes every open popover as it fills the screen (the
 * Fullscreen standard's "hide all popovers until"), and on a phone the touch
 * that asks is the same one that presses what it lands on: Menu would open
 * and shut again at once. What filling the screen shut is opened again. It
 * is told from what the player shut by when: the browser shuts them in the
 * rendering update that ends in its answer, before that update's animation
 * frames, so a popover a frame has passed since it shut was shut by someone
 * else. Tooltips are left to their buttons.
 */
function enterFullscreen(doc: Document): Promise<void> {
  let shut: HTMLElement[] = [];
  const heard = (event: Event): void => {
    const popover = event.target as HTMLElement;
    if ((event as ToggleEvent).newState !== 'closed') return;
    if (popover.popover !== 'auto') return;
    shut.push(popover);
    doc.defaultView?.requestAnimationFrame(() => {
      shut = shut.filter(p => p !== popover);
    });
  };
  doc.addEventListener('beforetoggle', heard, true);
  return doc.documentElement
    .requestFullscreen(REQUEST)
    .then(() => {
      // Shut from the top down: opened again from the bottom up, so that
      // one opened inside another finds it open.
      for (const popover of shut.toReversed()) {
        if (popover.isConnected && !popover.matches(':popover-open')) {
          popover.showPopover();
        }
      }
      holdLandscape(doc);
    })
    .catch(refused)
    .finally(() => doc.removeEventListener('beforetoggle', heard, true));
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

/** The pages whose browser was asked to fill the screen and has not answered. */
const asking = new WeakSet<Document>();

/**
 * Fill the screen, unless it is full already: by an earlier call, or as an
 * installed app's window is. The browser grants it only to a touch or a
 * click, and to what follows from one soon enough. Where the page cannot go
 * full screen, as in Safari on an iPhone, nothing is asked.
 */
export function fillScreen(doc: Document = document): void {
  if (asking.has(doc) || !doc.fullscreenEnabled || doc.fullscreenElement) {
    return;
  }
  if (doc.defaultView?.matchMedia('(display-mode: fullscreen)').matches) {
    return;
  }
  // Two fingers leave the map together, and the browser is asked once.
  asking.add(doc);
  void enterFullscreen(doc).then(() => asking.delete(doc));
}

/** The pages from which a finger was the last pointer to be lifted. */
const fingered = new WeakSet<Document>();

/**
 * Whether the pointer last lifted from the page was a finger's or a pen's,
 * and not a mouse's: what a tablet with a mouse beside it cannot say of
 * itself (ui/screen.ts). Known once bindFullscreenTouch listens.
 */
export function fingerLifted(doc: Document = document): boolean {
  return fingered.has(doc);
}

/**
 * Fill the screen whenever a finger is lifted and `wanted` says so, so that
 * a screen that was left is filled again at the next touch. A mouse is left
 * its window, on a tablet too. Returns the unbind.
 */
export function bindFullscreenTouch(
  target: EventTarget,
  doc: Document,
  wanted: () => boolean,
): () => void {
  const onLift = (event: Event): void => {
    if ((event as PointerEvent).pointerType === 'mouse') {
      fingered.delete(doc);
      return;
    }
    fingered.add(doc);
    if (wanted()) fillScreen(doc);
  };
  // Captured, as the map keeps its touches to itself.
  const capture = {capture: true};
  target.addEventListener('pointerup', onLift, capture);
  return () => target.removeEventListener('pointerup', onLift, capture);
}
