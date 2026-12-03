import {describe, expect, it} from 'vitest';
import {
  INITIAL_UPDATE_STATE,
  RELOAD_COOLDOWN_MS,
  loadingNewVersion,
  mayTakeOver,
  onControllerChange,
  onMatchReady,
  onPatienceOut,
  onStage,
  onWaiting,
  type UpdateStage,
  type UpdateState,
} from './updatePolicy';

const at = (stage: UpdateStage): UpdateState =>
  onStage(INITIAL_UPDATE_STATE, stage);

/** A controller change on a page that had one, with no reload before. */
const change = (
  state: UpdateState,
  opts: Partial<Parameters<typeof onControllerChange>[1]> = {},
): ReturnType<typeof onControllerChange> =>
  onControllerChange(state, {
    hadController: true,
    lastReloadAt: null,
    now: 1_000_000,
    ...opts,
  });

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
    const first = onWaiting(at('menu'), true);
    expect(first.takeOver).toBe(true);
    // Offered again (a second statechange, the stage re-announced): once.
    expect(onWaiting(first.state, true).takeOver).toBe(false);
    const {state, reload} = change(first.state);
    expect(reload).toBe(true);
    expect(state.reloading).toBe(true);
    // Nothing after the reload is asked for asks again.
    expect(change(state).reload).toBe(false);
    expect(onWaiting(state, true).takeOver).toBe(false);
  });

  it('on the loading screen: says so, and the ready match waits for the reload', () => {
    const {state} = onWaiting(at('loading'), true);
    expect(loadingNewVersion(state)).toBe(true);
    expect(onMatchReady(state)).toBe('wait');
    const reloaded = change(state);
    expect(reloaded.reload).toBe(true);
    expect(onMatchReady(reloaded.state)).toBe('wait');
    expect(loadingNewVersion(reloaded.state)).toBe(true);
  });

  it('with no update known when the match is ready: plays, and holds from then on', () => {
    const loading = at('loading');
    expect(loadingNewVersion(loading)).toBe(false);
    expect(onMatchReady(loading)).toBe('play');
    const playing = onStage(loading, 'match');
    expect(onWaiting(playing, true).takeOver).toBe(false);
    // Another tab took the new version, and this page's controller with it.
    expect(change(playing).reload).toBe(false);
  });

  it('never reloads a match, even one that took over just before it started', () => {
    // Asked on the loading screen; the match gave up waiting and started.
    const asked = onWaiting(at('loading'), true).state;
    const playing = onPatienceOut(asked);
    expect(playing.stage).toBe('match');
    expect(loadingNewVersion(playing)).toBe(false);
    expect(change(playing).reload).toBe(false);
    // The next menu may ask again.
    expect(onWaiting(onStage(playing, 'menu'), true).takeOver).toBe(true);
  });

  it('a reload already under way is not given up on', () => {
    const reloading = change(onWaiting(at('loading'), true).state).state;
    expect(onPatienceOut(reloading)).toBe(reloading);
  });

  it('picks a version parked during the match up at the menu', () => {
    const playing = at('match');
    const parked = onWaiting(playing, true);
    expect(parked.takeOver).toBe(false);
    const menu = onStage(parked.state, 'menu');
    const offered = onWaiting(menu, true);
    expect(offered.takeOver).toBe(true);
    expect(change(offered.state).reload).toBe(true);
  });

  it('does not reload for the first install, which has no old version', () => {
    expect(onWaiting(at('menu'), false).takeOver).toBe(false);
    expect(change(at('menu'), {hadController: false}).reload).toBe(false);
  });

  it('does not reload twice in a row', () => {
    const asked = onWaiting(at('menu'), true).state;
    const now = 5_000_000;
    const soon = change(asked, {lastReloadAt: now - 1_000, now});
    expect(soon.reload).toBe(false);
    // Settled, so that a match does not wait on it and the words go.
    expect(soon.state.asked).toBe(false);
    expect(onMatchReady(onStage(soon.state, 'loading'))).toBe('play');
    const later = change(asked, {
      lastReloadAt: now - RELOAD_COOLDOWN_MS,
      now,
    });
    expect(later.reload).toBe(true);
    // A clock that went backwards is no loop.
    expect(change(asked, {lastReloadAt: now + 1_000, now}).reload).toBe(true);
  });
});
