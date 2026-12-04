/**
 * When a new version of the game may take over the page: the decisions of
 * the service worker handshake (serviceWorker.ts), with the browser left
 * out so that they can be tested.
 *
 * A new version arrives as a service worker that has installed, with the
 * whole of its shell cached, and waits. It takes over only where nothing is
 * lost by reloading the page: on the start menu, and on the loading screen
 * of a match that has not started, whose address names everything needed
 * to open it again. Never in a running match, and never twice in a row.
 */

/**
 * Where the page is, as far as an update is concerned.
 * - `menu`: the start menu, the shelf of uploaded replays. Nothing there
 *   that a reload loses.
 * - `loading`: a match is being opened behind the loading screen. Its
 *   address (or a stash the reload keeps) opens the same match again; a
 *   match with others comes back to the seat stashed when it began.
 * - `held`: a match is up, the map editor is open, or the player waits in
 *   a room with others. Never reloaded.
 */
export type UpdateStage = 'menu' | 'loading' | 'held';

export interface UpdateState {
  readonly stage: UpdateStage;
  /** A waiting worker has been told to take over, and has not yet. */
  readonly asked: boolean;
  /** A new version controls the page, but the page still runs the old
   * one: it was in a match, or another tab let the new version in. */
  readonly stale: boolean;
  /** The page is reloading into the new version. */
  readonly reloading: boolean;
}

/** When the page last reloaded for an update (from sessionStorage, so it
 * outlives the reload), or null; and the time now. */
export interface ReloadClock {
  readonly lastReloadAt: number | null;
  readonly now: number;
}

export const INITIAL_UPDATE_STATE: UpdateState = {
  // Held until the router says where the page is.
  stage: 'held',
  asked: false,
  stale: false,
  reloading: false,
};

/** A second reload for an update this soon after the last one is a loop
 * (a worker that will not stay put), and the page stays where it is. */
export const RELOAD_COOLDOWN_MS = 30_000;

/** How long a match that is ready waits for a takeover already asked for,
 * before it gives up on it and plays. Taking over is a cache sweep and a
 * claim, normally a few milliseconds. */
export const TAKEOVER_PATIENCE_MS = 10_000;

/** Whether a new version may take the page here. */
export function mayTakeOver(stage: UpdateStage): boolean {
  return stage === 'menu' || stage === 'loading';
}

function looping(clock: ReloadClock): boolean {
  return (
    clock.lastReloadAt !== null &&
    clock.now >= clock.lastReloadAt &&
    clock.now - clock.lastReloadAt < RELOAD_COOLDOWN_MS
  );
}

/** Reload into the version that controls the page, if it may be here. */
function reloadIfStale(
  state: UpdateState,
  clock: ReloadClock,
): {state: UpdateState; reload: boolean} {
  const reload =
    state.stale &&
    !state.reloading &&
    mayTakeOver(state.stage) &&
    !looping(clock);
  return {state: reload ? {...state, reloading: true} : state, reload};
}

/**
 * A worker has installed and waits. `controlled`: a worker controls this
 * page already. Without one this is the first install, which has no old
 * version to replace and takes the page by itself.
 */
export function onWaiting(
  state: UpdateState,
  controlled: boolean,
): {state: UpdateState; takeOver: boolean} {
  const takeOver =
    controlled && !state.asked && !state.reloading && mayTakeOver(state.stage);
  return {state: takeOver ? {...state, asked: true} : state, takeOver};
}

/**
 * The page has a new controller.
 * @param hadController whether one controlled it before: the first install
 *   claims the page too, and that is no new version.
 */
export function onControllerChange(
  state: UpdateState,
  hadController: boolean,
  clock: ReloadClock,
): {state: UpdateState; reload: boolean} {
  if (state.reloading) return {state, reload: false};
  const settled = {...state, asked: false, stale: state.stale || hadController};
  return reloadIfStale(settled, clock);
}

/** The router has moved the page. A version that came in while it was in a
 * match takes it now, if it may here. */
export function onStage(
  state: UpdateState,
  stage: UpdateStage,
  clock: ReloadClock,
): {state: UpdateState; reload: boolean} {
  return reloadIfStale({...state, stage}, clock);
}

/**
 * The match is ready to be looked at. It plays, and from then on holds any
 * update, unless a takeover is under way: then it stays behind the loading
 * screen for the reload, which opens the same match in the new version.
 */
export function onMatchReady(state: UpdateState): 'play' | 'wait' {
  return state.asked || state.reloading ? 'wait' : 'play';
}

/** The match starts: no update takes the page from here until the menu. */
export function onMatchStart(state: UpdateState): UpdateState {
  return {...state, stage: 'held'};
}

/**
 * A ready match waited TAKEOVER_PATIENCE_MS and no takeover came (the
 * worker asked was replaced, or will not activate): it plays, and the
 * takeover is forgotten, so that the next menu can ask again.
 */
export function onPatienceOut(state: UpdateState): UpdateState {
  return state.reloading ? state : {...state, stage: 'held', asked: false};
}

/** The loading screen says "Loading new version" instead of its own words. */
export function loadingNewVersion(state: UpdateState): boolean {
  return state.asked || state.reloading;
}
