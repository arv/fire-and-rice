import {describe, expect, it} from 'vitest';
import {
  INITIAL_UPDATE_STATE,
  RELOAD_COOLDOWN_MS,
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

/** No reload for an update yet in this tab. */
const FRESH: ReloadClock = {lastReloadAt: null, now: 1_000_000};

/** The router has put the page on `stage`, from `from`. */
const go = (
  stage: UpdateStage,
  from: UpdateState = INITIAL_UPDATE_STATE,
): UpdateState => onStage(from, stage, FRESH).state;

/** A worker that waits is offered the page, which a worker controls. */
const offered = (state: UpdateState): UpdateState =>
  onWaiting(state, true).state;

/** The page gets a new controller, on a page that had one. */
const change = (
  state: UpdateState,
  clock: ReloadClock = FRESH,
): ReturnType<typeof onControllerChange> =>
  onControllerChange(state, true, clock);

describe('updatePolicy', () => {
  it('holds until the router says where the page is', () => {
    expect(onWaiting(INITIAL_UPDATE_STATE, true).takeOver).toBe(false);
  });

  it('lets a new version take the menu and the loading screen, not a match', () => {
    expect(mayTakeOver('menu')).toBe(true);
    expect(mayTakeOver('loading')).toBe(true);
    expect(mayTakeOver('match')).toBe(false);
  });

  it('on the menu: takes over once, then reloads into it', () => {
    const first = onWaiting(go('menu'), true);
    expect(first.takeOver).toBe(true);
    // Offered again (a second statechange, the stage re-announced): once.
    expect(onWaiting(first.state, true).takeOver).toBe(false);
    const {state, reload} = change(first.state);
    expect(reload).toBe(true);
    expect(state.reloading).toBe(true);
    // Nothing after the reload is asked for reloads or asks again.
    expect(change(state).reload).toBe(false);
    expect(onStage(state, 'menu', FRESH).reload).toBe(false);
    expect(onWaiting(state, true).takeOver).toBe(false);
  });

  it('on the loading screen: says so, and the ready match waits for the reload', () => {
    const asked = offered(go('loading'));
    expect(loadingNewVersion(asked)).toBe(true);
    expect(onMatchReady(asked)).toBe('wait');
    const reloaded = change(asked);
    expect(reloaded.reload).toBe(true);
    expect(onMatchReady(reloaded.state)).toBe('wait');
    expect(loadingNewVersion(reloaded.state)).toBe(true);
  });

  it('with no update known when the match is ready: plays, and holds from then on', () => {
    const loading = go('loading');
    expect(loadingNewVersion(loading)).toBe(false);
    expect(onMatchReady(loading)).toBe('play');
    const playing = onMatchStart(loading);
    expect(onWaiting(playing, true).takeOver).toBe(false);
  });

  it('never reloads a match, even one asked for just before it started', () => {
    // Asked on the loading screen; the match gave up waiting and started.
    const playing = onPatienceOut(offered(go('loading')));
    expect(playing.stage).toBe('match');
    expect(loadingNewVersion(playing)).toBe(false);
    const late = change(playing);
    expect(late.reload).toBe(false);
    // The page runs the old version under the new one, until the menu.
    expect(late.state.stale).toBe(true);
    expect(onStage(late.state, 'menu', FRESH).reload).toBe(true);
  });

  it('a reload already under way is not given up on', () => {
    const reloading = change(offered(go('loading'))).state;
    expect(onPatienceOut(reloading)).toBe(reloading);
  });

  it('picks a version parked during the match up at the menu', () => {
    const playing = onMatchStart(go('loading'));
    const parked = onWaiting(playing, true);
    expect(parked.takeOver).toBe(false);
    const menu = go('menu', parked.state);
    const offer = onWaiting(menu, true);
    expect(offer.takeOver).toBe(true);
    expect(change(offer.state).reload).toBe(true);
  });

  it('a version another tab let in during the match reloads at the menu, not before', () => {
    const playing = onMatchStart(go('loading'));
    const changed = change(playing);
    expect(changed.reload).toBe(false);
    // The editor is no place for it either.
    expect(onStage(changed.state, 'match', FRESH).reload).toBe(false);
    const menu = onStage(changed.state, 'menu', FRESH);
    expect(menu.reload).toBe(true);
    expect(menu.state.reloading).toBe(true);
  });

  it('does not reload for the first install, which has no old version', () => {
    expect(onWaiting(go('menu'), false).takeOver).toBe(false);
    const first = onControllerChange(go('menu'), false, FRESH);
    expect(first.reload).toBe(false);
    expect(first.state.stale).toBe(false);
    expect(onStage(first.state, 'menu', FRESH).reload).toBe(false);
  });

  it('does not reload twice in a row', () => {
    const asked = offered(go('menu'));
    const now = 5_000_000;
    const guarded = {lastReloadAt: now - 1_000, now};
    const soon = change(asked, guarded);
    expect(soon.reload).toBe(false);
    // Settled, so that a match does not wait on it and the words go.
    expect(soon.state.asked).toBe(false);
    expect(loadingNewVersion(soon.state)).toBe(false);
    const loading = onStage(soon.state, 'loading', guarded);
    expect(loading.reload).toBe(false);
    expect(onMatchReady(loading.state)).toBe('play');
    // Nor on the way back to the menu while the guard holds.
    expect(onStage(soon.state, 'menu', guarded).reload).toBe(false);
    const later = {lastReloadAt: now - RELOAD_COOLDOWN_MS, now};
    expect(change(asked, later).reload).toBe(true);
    // A clock that went backwards is no loop.
    expect(change(asked, {lastReloadAt: now + 1_000, now}).reload).toBe(true);
  });
});
