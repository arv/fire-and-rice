/**
 * Service worker registration and the update handshake.
 *
 * The worker itself (src/app/sw.js, stamped into dist/sw.js by
 * build/swPlugin.ts) does the caching; this module decides *when* a new
 * one is allowed to take over, by the rules in updatePolicy.ts. That
 * matters because a worker that claimed its clients the moment it installed
 * would swap the shell out from under a running game. Instead the new
 * worker waits, and is waved through from the start menu or the loading
 * screen, where the page reloads into it and loses nothing.
 */

import {stashGet, stashSet} from './stash';
import {
  INITIAL_UPDATE_STATE,
  TAKEOVER_PATIENCE_MS,
  loadingNewVersion,
  mayTakeOver,
  onControllerChange,
  onMatchReady,
  onMatchStart,
  onPatienceOut,
  onStage,
  onWaiting,
  type ReloadClock,
  type UpdateStage,
  type UpdateState,
} from './updatePolicy';

const SW_URL = '/sw.js';

/** When this tab last reloaded for an update: the loop guard's memory. */
const RELOADED_AT = 'serf-sw-reloaded-at';

/** How often the menu, left open, asks whether there is a new version. */
const MENU_CHECK_MS = 15 * 60_000;

let state: UpdateState = INITIAL_UPDATE_STATE;
/** The registration this page is watching, once install() has one. */
let watched: ServiceWorkerRegistration | null = null;
/** Whether a worker controlled the page when it loaded, or since. */
let hadController = false;
/** Told whenever the loading screen's words should change. */
let onNewVersion: (loading: boolean) => void = () => undefined;
/** Run just before the page reloads into a new version. */
let beforeReload: () => void = () => undefined;
/** Told when the state changes: matches waiting on a takeover. */
const listeners = new Set<() => void>();

function setState(next: UpdateState): void {
  const was = loadingNewVersion(state);
  state = next;
  if (loadingNewVersion(next) !== was) onNewVersion(loadingNewVersion(next));
  for (const listener of listeners) listener();
}

function offer(worker: ServiceWorker): void {
  const {state: next, takeOver} = onWaiting(
    state,
    navigator.serviceWorker.controller !== null,
  );
  setState(next);
  if (takeOver) worker.postMessage({type: 'skip-waiting'});
}

function track(worker: ServiceWorker | null): void {
  if (!worker) return;
  if (worker.state === 'installed') {
    offer(worker);
    return;
  }
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed') offer(worker);
  });
}

function clock(): ReloadClock {
  const raw = Number(stashGet('session', RELOADED_AT));
  return {
    lastReloadAt: Number.isFinite(raw) && raw > 0 ? raw : null,
    now: Date.now(),
  };
}

/** Apply a decision: the new state, and the reload if it says so. */
function apply(decision: {state: UpdateState; reload: boolean}): void {
  setState(decision.state);
  if (!decision.reload) return;
  stashSet('session', RELOADED_AT, String(Date.now()));
  beforeReload();
  location.reload();
}

function controllerChanged(): void {
  const decision = onControllerChange(state, hadController, clock());
  hadController = true;
  apply(decision);
}

/** Ask the server for a newer worker. Never awaited: whatever it finds
 * lands as an event, while there is still somewhere to take over. */
function checkForUpdate(): void {
  if (watched && navigator.onLine) {
    void watched.update().catch(() => undefined);
  }
}

/**
 * Where the page is now (see UpdateStage). Called by the router as it
 * moves. Where an update may take over, a worker that installed while the
 * page was elsewhere is offered the page again — 'installed' is not a state
 * a worker enters twice — and the server is asked for a newer one.
 */
export function setUpdateStage(stage: UpdateStage): void {
  apply(onStage(state, stage, clock()));
  const registration = watched;
  // Still resolving: install() tracks both workers itself when it lands.
  if (!registration || !mayTakeOver(stage) || state.reloading) return;
  track(registration.waiting);
  track(registration.installing);
  // A launch never waits on the network for this.
  checkForUpdate();
}

/**
 * A match is ready to be looked at. Resolves when it may start, after which
 * no update takes the page; never resolves when the page is reloading into
 * a new version instead (the reload opens the same match). A takeover that
 * does not come within TAKEOVER_PATIENCE_MS is given up on.
 */
export function matchReady(): Promise<void> {
  return new Promise(resolve => {
    const play = (next: UpdateState): void => {
      listeners.delete(check);
      clearTimeout(patience);
      setState(next);
      resolve();
    };
    const check = (): void => {
      if (onMatchReady(state) === 'play') play(onMatchStart(state));
    };
    const patience = setTimeout(() => {
      if (!state.reloading) play(onPatienceOut(state));
    }, TAKEOVER_PATIENCE_MS);
    listeners.add(check);
    check();
  });
}

/**
 * Register the worker in a production build; in dev, remove any.
 * @param opts.onNewVersion the loading screen's words: true while the page
 *   is taking a new version.
 * @param opts.beforeReload put back anything the reload needs that this
 *   page has already taken out of storage.
 */
export function registerServiceWorker(opts: {
  onNewVersion: (loading: boolean) => void;
  beforeReload: () => void;
}): void {
  onNewVersion = opts.onNewVersion;
  beforeReload = opts.beforeReload;
  if (!('serviceWorker' in navigator)) return;
  if (import.meta.env.DEV) {
    // Dev serves from Vite with no hashed names; a worker left over from a
    // production build (or a preview on the same localhost port) would
    // happily answer with last week's bundle. A production build, on
    // localhost or anywhere, does install one.
    void navigator.serviceWorker.getRegistrations().then(regs => {
      for (const reg of regs) void reg.unregister();
    });
    return;
  }
  hadController = navigator.serviceWorker.controller !== null;
  navigator.serviceWorker.addEventListener(
    'controllerchange',
    controllerChanged,
  );
  // A menu left open, or come back to, asks again now and then: only the
  // menu, where a new version may take the page at once.
  const fromMenu = (): void => {
    if (state.stage === 'menu' && document.visibilityState === 'visible') {
      checkForUpdate();
    }
  };
  setInterval(fromMenu, MENU_CHECK_MS);
  document.addEventListener('visibilitychange', fromMenu);
  // Registration competes with the boot fetches — the models, the worker
  // bundle — for connections. Losing that race costs the first launch
  // nothing and wins nothing either, so wait until the page has its bytes.
  const start = (): void => {
    void install().catch((err: unknown) => {
      // Offline support is a bonus; the game does not depend on it.
      console.warn('[sw] not registered:', err);
    });
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, {once: true});
}

async function install(): Promise<void> {
  const script = new URL(SW_URL, location.href).href;
  const existing = await navigator.serviceWorker.getRegistration('/');
  const current = existing?.active ?? existing?.waiting ?? existing?.installing;
  // Only register when there is nothing to register. Re-registering an
  // identical worker is meant to be a cheap no-op, but its promise joins
  // the registration's job queue behind the update check the browser
  // queued for this navigation — which Chrome is in no hurry to run, and
  // measurably does not, so awaiting it strands everything below.
  const registration =
    existing && current?.scriptURL === script
      ? existing
      : await navigator.serviceWorker.register(SW_URL, {
          scope: '/',
          // Our own static server marks .js immutable for a year. That is
          // right for hashed chunks and very wrong for the worker script,
          // the one file whose freshness decides whether an update is
          // ever seen.
          updateViaCache: 'none',
        });
  watched = registration;

  // Three ways a new worker can be in play by now: parked from an earlier
  // visit that was mid-match when it arrived, still installing from one, or
  // about to be found by the check below. All of them arrive here as
  // events, which is what lets the check be asked for and then forgotten.
  registration.addEventListener('updatefound', () =>
    track(registration.installing),
  );
  // Ask outright rather than trusting the browser's own check: every launch
  // here is a navigation the worker answers from its cache, and Chrome is
  // free to defer the update that navigation implies. One GET of a few KB,
  // never awaited by the game; and not from a match already playing.
  setUpdateStage(state.stage);
}
