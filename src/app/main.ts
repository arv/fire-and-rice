import {
  activeAccount,
  activeAccountId,
  followAccountSwitches,
  LOAD_PENDING,
} from '../net/activeAccount';
import type {LobbyResult} from '../net/lobbyClient';
import {fetchShippedArt, SHIPPED_ART} from '../render/art/shippedArt.ts';
import {groundBytes} from '../render/groundBytes.ts';
import {REPLAY_VERSION} from '../shared/replayVersion';
import {WORLD_SAVE_VERSION, canReadSave} from '../shared/saveVersion';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import {installCursors} from '../ui/cursorArt.ts';
import {
  bindFullscreenKeys,
  bindFullscreenTouch,
  fillScreen,
  fingerLifted,
} from '../ui/fullscreen';
import {mountMenu, unmountMenu} from '../ui/MenuApp';
import {coarsePointer} from '../ui/screen';
import {resetMatchState} from '../ui/store';
import {loadUiArt} from '../ui/uiArt';
import {clearFatal, fatal, showFatal} from './fatalScreen';
import {configFromUrl, type GameConfig} from './gameConfig';
import {heldReload} from './heldReload';
import {hideLoading, showLoading, showLoadingNewVersion} from './loadingScreen';
import type {MatchOptions} from './matchScreen';
import {onPrintTurn} from './printSwitch';
import {parseReplay} from './replay';
import {readReplayFile, readStagedReplay} from './replayStore';
import {fetchUploadedReplay} from './replayUpload';
import {startRouter} from './router';
import {readSaveWorldVersion, splitSave} from './saveEnvelope';
import {readSaveFile} from './saveStore';
import type {Screen} from './screen';
import {registerServiceWorker, setUpdateStage} from './serviceWorker';
import {stashGet, stashSet} from './stash';

/**
 * The app's entry point: the boot handshake, and the router that decides
 * which screen a URL names.
 *
 * What it deliberately does NOT carry is any one screen's weight. The match
 * (matchScreen.ts, and with it three.js), the map editor and the replay
 * shelf each arrive as their own chunk.
 */

// The sim<->render hot path runs over SharedArrayBuffer, which requires
// cross-origin isolation. Fail loudly at boot rather than mysteriously later.
if (!crossOriginIsolated) {
  fatal(
    'This page is not cross-origin isolated, so SharedArrayBuffer is unavailable. ' +
      'The server must send "Cross-Origin-Opener-Policy: same-origin" and ' +
      '"Cross-Origin-Embedder-Policy: require-corp" (vite.config.ts does this for dev).',
  );
}

/**
 * Launch parameters. Any of these means the player has already chosen a
 * game — anything else (a bare '/') gets the menu. A room (?mp=CODE) is not
 * among them: its lobby is a face of the menu.
 */
const LAUNCH_PARAMS = [
  'ai',
  'players',
  'seed',
  'size',
  'mission',
  'replay',
  'rewatch',
  'uploaded',
  'load',
];

/**
 * Has a game been chosen? A pending load counts: the GPU-loss rescue
 * stashes the name of the save it just wrote and reloads, and that handoff
 * must not bounce back to the menu. (The menu's own Load goes through
 * ?load=<name>, which is a launch param like any other.)
 */
function gameChosen(params: URLSearchParams): boolean {
  return (
    LAUNCH_PARAMS.some(k => params.has(k)) ||
    stashGet('session', LOAD_PENDING) !== null
  );
}

/**
 * What screen a URL names. Two URLs with the same key are the same screen,
 * and routing between them does nothing. A match's key carries its whole
 * query, so one match never silently stands in for another.
 */
function screenKey(): string {
  // The uploaded-replay shelf is named by its path, ahead of everything
  // else, so a stray parameter cannot turn it into a match. Its query is
  // part of the key: ?key= and ?relay= say whose shelf may be read.
  if (location.pathname === '/all-replays') {
    return `all-replays:${location.search}`;
  }
  // The guide is one screen whatever page of it is open: a link inside it
  // turns the page in place (Screen.onRouteChange).
  if (location.pathname === '/docs' || location.pathname.startsWith('/docs/')) {
    return 'docs';
  }
  const params = new URLSearchParams(location.search);
  if (params.has('editor')) return 'editor';
  return gameChosen(params) ? `match:${location.search}` : 'menu';
}

/** What is on the page right now; see app/screen.ts. */
let current: Screen | null = null;

/** The reload that makes a signed-out player's page the guest's: never in
 * a match or the editor. */
const signedOutReload = heldReload();

/** The match's chunk, once the menu has fetched it. */
let matchChunk: typeof import('./matchScreen') | undefined;

/** The key of a match the lobby handed over. Its address stays the menu's
 * (?mp=CODE, which is how a reload finds the seat again), so it needs a key
 * of its own, or the way back to the menu would look like no change. */
const NET_MATCH_KEY = 'match:net';

/** Build the playing screen, fetching its chunk first. */
async function runMatch(
  config: GameConfig,
  opts: MatchOptions,
  key: string,
): Promise<Screen> {
  // A phone's match fills the screen from the tap that began it, so that
  // the screen changes under the loading screen and not under the first
  // touch of the map. A match that began otherwise (a link, a reload, the
  // host's start) is filled by that first touch: see boot(). A mouse beside
  // a tablet begins a match in its window.
  if (coarsePointer() && fingerLifted() && navigator.userActivation?.isActive) {
    fillScreen();
  }
  // Up before the chunk is fetched; the match takes it down when it can be
  // looked at, and so does a match that fails or is replaced.
  const claim = showLoading();
  // Until the match is ready, a new version may still take the page: the
  // reload opens this same match (see carriedLoad for the one thing the
  // address does not hold).
  setUpdateStage('loading');
  try {
    const {runMatch: build} = await import('./matchScreen');
    return await build(config, opts, key);
  } catch (err) {
    hideLoading(claim);
    throw err;
  }
}

/**
 * Which routing attempt is the live one. Building a screen is asynchronous
 * — assets, a world, sometimes a socket — and the player can navigate again
 * inside that gap: Back out of a launch, or press Quit while a replay is
 * still being read off disk. The screen that arrives late has to notice
 * that the page moved on and take itself apart, or it would mount on top of
 * whatever replaced it and leak everything it built.
 */
let generation = 0;

/**
 * The save this routing attempt took out of the session stash (the GPU-loss
 * rescue's or the editor's handoff), while its match is still loading. The
 * address does not name it, so a reload into a new version puts it back.
 */
let carriedLoad: string | null = null;

/**
 * Put the screen the URL names on the page, taking down whatever is there.
 * Every screen change goes through here — the menu's launch, the end
 * card's buttons, and the browser's own back gesture alike.
 */
async function route(opts: {force?: boolean} = {}): Promise<void> {
  // Whatever went wrong belongs to the screen being left behind.
  clearFatal();
  const key = screenKey();
  if (signedOutReload.moving(key)) return;
  // The same screen asking for itself is the menu moving its own address
  // bar, and tearing it down and rebuilding it would be visible. `force`
  // is how the two genuine exceptions say so: Play again and Watch again
  // both mean "this exact screen, from the top". A screen that navigates
  // within itself still hears about the move (see Screen.onRouteChange).
  if (!opts.force && current && current.key === key) {
    current.onRouteChange?.();
    return;
  }
  const gen = ++generation;
  /** Hand a freshly built screen the page, or take it apart if the page has
   * already gone somewhere else. */
  const present = (screen: Screen): void => {
    if (gen === generation) current = screen;
    else screen.dispose();
  };
  current?.dispose();
  current = null;
  carriedLoad = null;
  // Between screens the page owns nothing: no world, no HUD state, no
  // stock from a village that has already fallen.
  resetMatchState();
  // Where a new version may take the page: the menu and the shelf lose
  // nothing to a reload, a match loading reopens itself, and the editor
  // holds work that is nowhere else.
  setUpdateStage(
    key === 'editor' ? 'held' : key.startsWith('match:') ? 'loading' : 'menu',
  );

  const launchParams = new URLSearchParams(location.search);
  // Neither the editor nor the shelf draws a match: what the menu got ready
  // for one goes, graphics context and all.
  if (key === 'editor' || key === 'docs' || key.startsWith('all-replays:')) {
    matchChunk?.coolMatch();
  }
  if (key === 'editor') {
    const {mountEditor} = await import('../editor/editorScreen');
    present(
      await mountEditor(document.getElementById('canvas') as HTMLCanvasElement),
    );
    return;
  }
  if (key === 'docs') {
    const {mountDocs} = await import('../areas/docs/docsScreen');
    const guide = mountDocs();
    present({
      key,
      dispose: () => guide.dispose(),
      onRouteChange: () => guide.onRouteChange(),
    });
    return;
  }
  if (key.startsWith('all-replays:')) {
    const {mountUploadedReplays} =
      await import('../areas/replays/replaysScreen');
    const shelf = mountUploadedReplays();
    present({key, dispose: () => shelf.dispose()});
    return;
  }
  if (key === 'menu') {
    mountMenu({onBegin: result => void startNetMatch(result)});
    // The village is drawn in the look it was made in: a turn to or from
    // the print in the menu's settings makes it again.
    const stopRemaking = onPrintTurn(() => {
      if (current?.key !== 'menu' || !matchChunk) return;
      matchChunk.coolMatch();
      matchChunk.warmMatch();
    });
    present({
      key,
      dispose: () => {
        stopRemaking();
        unmountMenu();
      },
    });
    // Fetch the match's chunk behind the menu, so Play starts no download.
    void import('./matchScreen')
      .then(match => {
        matchChunk = match;
        // And what its first frame needs that can be made now, which is the
        // village behind the menu too, if the player is still here to see it.
        if (current?.key === 'menu') match.warmMatch();
      })
      .catch(() => undefined);
    // And the art, so that the match finds it ready. A match says so if it
    // cannot be had; the menu does without its village.
    void import('../render/art/gameArt.ts')
      .then(art => art.loadGameArt())
      .then(loaded => loaded.ready)
      .then(() => {
        // For tools/perf/startup.mjs: the menu has the art, so Start is the
        // second match of a visit.
        Object.assign(window, {__serfArtReady: true});
      })
      .catch(() => undefined);
    return;
  }

  // ?replay=<name>: watch a saved replay from OPFS. The name is the menu's
  // pick (or a hand-edited URL — readReplayFile screens it); the log itself
  // carries the whole world recipe, so nothing else in the URL matters.
  //
  // ?rewatch: the same screen over the scratch slot instead of the shelf —
  // the end card's "Watch replay" before the match is decided (a solo seat
  // out while the computers fight on), or when the shelf would not take the
  // finished match (app/replayStore.ts, keepFinishedMatch). It has
  // no name because there is only ever one; ?replay= wins if both are
  // somehow in the URL, since that one names a file the player kept.
  //
  // ?uploaded=<id>: the same screen over a recording the server holds —
  // one of the matches clients file when they end (app/replayUpload.ts),
  // which the shelf at /all-replays lists. ?key= rides along where the server
  // was started with one. Ranked below ?replay= for the same reason
  // ?rewatch is: a file the player kept is the more deliberate ask.
  const replayParam = launchParams.get('replay');
  const uploadedParam =
    replayParam === null ? launchParams.get('uploaded') : null;
  const rewatch =
    replayParam === null &&
    uploadedParam === null &&
    launchParams.has('rewatch');
  if (replayParam !== null || uploadedParam !== null || rewatch) {
    const raw = rewatch
      ? await readStagedReplay()
      : uploadedParam !== null
        ? await fetchUploadedReplay(uploadedParam, launchParams.get('key'))
        : await readReplayFile(replayParam!);
    const replay = raw !== null ? parseReplay(raw) : null;
    /** What the failures below call the recording they cannot play. */
    const what = rewatch
      ? 'The match you just played'
      : uploadedParam !== null
        ? `The uploaded replay "${uploadedParam}"`
        : `The replay "${replayParam}"`;
    if (!replay) {
      fatal(
        rewatch
          ? `${what} is no longer here. Only the last match is kept for ` +
              'watching back, and clearing this site’s data takes it. ' +
              'Use “Save replay” to keep one for good.'
          : uploadedParam !== null
            ? `${what} could not be fetched. The server may be unreachable, ` +
              'the recording may have aged off the shelf, or the shelf may ' +
              'be closed to this browser.'
            : `${what} could not be loaded, and may have been deleted.`,
        {
          menu: true,
        },
      );
    }
    // Playback re-runs the sim, and the sim is version-bound: the same
    // commands against a retuned tick produce a different match. Refuse
    // rather than diverge silently — the menu greys these rows out, but
    // the URL is hand-editable. (A staged recording is this build's own,
    // so this is the shelf's check; it costs nothing to run on both.)
    if (replay.replayVersion !== REPLAY_VERSION) {
      fatal(
        `${what} was recorded under replay version ` +
          `${replay.replayVersion}. This build plays version ${REPLAY_VERSION}, ` +
          `so the match would not come out the way it was played.`,
        {menu: true},
      );
    }
    present(
      await runMatch(
        {
          ...replay.config,
          myPlayerId: replay.config.myPlayerId ?? 0,
        },
        // A replay that resumes from a save resumes its fog too
        // (ReplayData.explored), which the sim reads off the log.
        {replay},
        key,
      ),
    );
    return;
  }

  // Which saved game this match boots from, if any. Two ways in, and the
  // in-tab one wins: the GPU-loss rescue writes a save and stashes its
  // name in sessionStorage (per-tab, so a second open tab can never steal
  // or duplicate the handoff), and that file is the world the player was
  // actually standing in — ?load=<name>, which the menu's shelf and every
  // ordinary reload of this URL carry, is the older intent.
  const pending = stashGet('session', LOAD_PENDING);
  stashSet('session', LOAD_PENDING, null);
  carriedLoad = pending;
  let raw: string | null = null;
  /** What to call the village in a message about it. */
  let loadName: string | null = null;
  // A handoff from before saves became files is the save itself, not a
  // name. Rare — it takes an upgrade landing between the stash and the
  // reload — but the world in it is somebody's village.
  if (pending !== null && pending.startsWith('{')) raw = pending;
  else {
    loadName = pending ?? launchParams.get('load');
    if (loadName !== null) {
      raw = await readSaveFile(loadName);
      if (raw === null) {
        fatal(
          `The saved game "${loadName}" could not be loaded, and may have been deleted.`,
          {
            menu: true,
          },
        );
      }
    }
  }
  // A solo save is an envelope: the worker's world string plus the fog's
  // memory. Split it here — the worker gets exactly the string it wrote,
  // and the explored grid waits for the fog to exist.
  let loadData: string | undefined;
  let fogSeed: string | undefined;
  if (raw !== null) {
    const split = splitSave(raw);
    // The version the world was written in, checked here rather than left
    // to the worker. The worker does refuse an older one — but it refuses
    // by throwing, which reaches this side as "sim worker failed: …" and
    // says nothing a player can act on. The shelf greys these rows out;
    // the URL is hand-editable, a save can be dropped in from anywhere,
    // and the GPU-loss handoff carries a name rather than a version.
    const written = readSaveWorldVersion(split.world);
    if (written !== undefined && !canReadSave(written)) {
      fatal(
        `${loadName !== null ? `The saved game "${loadName}"` : 'That saved game'} was ` +
          `written in save format ${written}. This build reads format ` +
          `${WORLD_SAVE_VERSION} and cannot open that village.`,
        {menu: true},
      );
    }
    loadData = split.world;
    fogSeed = split.explored;
  }
  try {
    present(
      await runMatch(configFromUrl(location.search), {loadData, fogSeed}, key),
    );
  } finally {
    if (gen === generation) carriedLoad = null;
  }
}

/** Swap the lobby for its match, in place. */
async function startNetMatch(lobby: LobbyResult): Promise<void> {
  const gen = ++generation;
  current?.dispose();
  current = null;
  carriedLoad = null;
  resetMatchState();
  try {
    const screen = await runMatch(
      {
        // The world is the server's: of this recipe only the seats are read.
        seed: 0,
        players: lobby.seats.map(s => ({
          kind: s.kind === 'ai' ? PlayerKind.ai : PlayerKind.human,
        })),
        adminEnabled: false,
        myPlayerId: lobby.myPlayerId,
      },
      {net: lobby.net},
      NET_MATCH_KEY,
    );
    // The player may have left while it was being built.
    if (gen === generation) current = screen;
    else screen.dispose();
  } catch (err) {
    console.error('[app] the match failed to come up:', err);
    showFatal(err instanceof Error ? err.message : String(err), {menu: true});
  }
}

/**
 * Put the screen on the page, and say so when it cannot be put there.
 *
 * Building a screen is fallible in ways that have nothing to do with the
 * player — a save the sim refuses, a mission chunk that will not fetch, a
 * worker that dies on the way up — and the router has nowhere to take a
 * rejection: a back gesture has no caller at all, and a click handler has
 * no more idea what to do with one than it does. It logged and stopped,
 * which left the page exactly as route() had already made it: torn down,
 * empty, and silent. A screen that fails puts the card up instead, with
 * the way back to the menu on it.
 *
 * Failures raised by fatal() have already drawn their own card by the time
 * they arrive here, and showFatal keeps the first one — so the specific
 * message wins over this general one.
 */
async function routeSafely(opts: {force?: boolean} = {}): Promise<void> {
  try {
    await route(opts);
  } catch (err) {
    console.error('[app] the screen failed to come up:', err);
    showFatal(err instanceof Error ? err.message : String(err), {menu: true});
  }
}

/** Something the player types into, which keeps its context menu: copy and
 * paste are how room codes travel. */
function isTextEntry(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return [
      'text',
      'search',
      'password',
      'email',
      'url',
      'number',
      'tel',
    ].includes(target.type);
  }
  return target instanceof HTMLElement && target.isContentEditable;
}

/** What every screen that draws a valley wants first, asked for as the page
 * starts, before the match's own code: a build's art, the most there is to
 * download, and the ground's paintings. */
function startEarly(): void {
  const key = screenKey();
  if (key !== 'menu' && !key.startsWith('match:')) return;
  void groundBytes();
  if (SHIPPED_ART && new URLSearchParams(location.search).get('art') !== '0') {
    fetchShippedArt(key !== 'menu');
  }
}

async function boot(): Promise<void> {
  startEarly();
  void loadUiArt();
  installCursors(document.documentElement);
  // Right-click gives orders, and long-press will be a command gesture.
  document.addEventListener('contextmenu', e => {
    // The guide is a page to read, whose links can be copied or opened apart.
    if (!isTextEntry(e.target) && current?.key !== 'docs') e.preventDefault();
  });
  // Alt+Enter is for every screen, so no one screen binds it.
  bindFullscreenKeys(window, document);
  // A phone's match is full screen, always (Erik, 2026-12-05), and the
  // start screen is as the player left it. A screen that was left is filled
  // again by the next touch of the match.
  bindFullscreenTouch(
    window,
    document,
    () => coarsePointer() && current?.key.startsWith('match:') === true,
  );
  // Signing in or out in another tab switches this one too (the session
  // cookie is the browser's, not the tab's): it reloads as the new account.
  followAccountSwitches();
  // A new version takes over on the menu or the loading screen, never in a
  // match; route() says which the page is on as it moves.
  registerServiceWorker({
    onNewVersion: showLoadingNewVersion,
    beforeReload: () => {
      if (carriedLoad !== null) {
        stashSet('session', LOAD_PENDING, carriedLoad);
      }
    },
  });
  // The server confirms the account this page runs as; where it says
  // another, the page reloads as that one. Not knowing is no switch. A
  // signed-in player's settings and progress then sync with their account;
  // a guest's page loads nothing for it.
  void activeAccount().catch(() => undefined);
  if (activeAccountId() !== null)
    void import('../net/sync').then(
      sync =>
        sync.startSync({
          signedOut: () => signedOutReload.request(current?.key ?? null),
        }),
      () => undefined,
    );
  startRouter(routeSafely);
  await routeSafely();
}

void boot().catch((err: unknown) =>
  fatal(err instanceof Error ? err.message : String(err)),
);
