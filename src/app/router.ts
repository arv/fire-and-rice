/**
 * The page's one navigator.
 *
 * Serf Valley used to change screens by changing `location`: the start menu wrote
 * `location.search` and the whole document came back up in a match. It
 * worked, and it cost a full reload for every launch — the bundle re-parsed,
 * the models re-fetched from cache, the WebGL context re-negotiated. It also
 * cost the one thing that cannot be re-negotiated: unloading a document
 * fully exits fullscreen, so a player who asked for it was dropped out of it
 * on the way into the very match they asked for.
 *
 * Multiplayer never had that problem — the War Council hands its match over
 * in place — and this module gives every other screen change the same shape.
 * A navigation here changes the URL and calls one handler; nothing unloads.
 *
 * The URL stays the source of truth rather than becoming decoration. Every
 * screen is still fully described by its query string, so a real reload — a
 * shared link, the GPU-loss recovery, the service worker's update swap —
 * lands exactly where it did before.
 *
 * Where the Navigation API exists (Baseline as of early 2026) it is the
 * better half of this: one `navigate` event covers our own calls and the
 * back/forward gestures alike, so Back out of a match runs the same code
 * path as Quit to menu instead of being a reload. Elsewhere the same shape
 * is assembled out of pushState and popstate.
 */

/**
 * What the app does when the URL becomes a different screen.
 *
 * `force` is set by the two navigations that name the screen already on the
 * glass and mean it: Play again and Watch again. Everything else is
 * expected to be idempotent — the menu edits its own address bar as the
 * council names a room, and both pushState and replaceState arrive here as
 * navigations.
 */
export type RouteHandler = (opts: {force: boolean}) => Promise<void>;

/** The slice of the Navigation API this uses, structurally — the DOM lib
 * cannot be relied on to describe it yet. */
interface NavigateEventLike extends Event {
  readonly canIntercept: boolean;
  readonly hashChange: boolean;
  readonly downloadRequest: string | null;
  readonly formData: unknown;
  readonly navigationType: 'push' | 'replace' | 'reload' | 'traverse';
  readonly destination: {readonly url: string};
  readonly info: unknown;
  intercept(opts: {handler: () => Promise<void>}): void;
}
interface NavigationLike extends EventTarget {
  readonly currentEntry: {readonly index: number} | null;
  entries(): readonly {readonly url: string | null}[];
  navigate(
    url: string,
    opts?: {history?: 'auto' | 'push' | 'replace'; info?: unknown},
  ): {committed: Promise<unknown>; finished: Promise<unknown>};
}

function navigationApi(): NavigationLike | null {
  return (
    (window as unknown as {navigation?: NavigationLike}).navigation ?? null
  );
}

/**
 * Whether the server, not a screen, answers this URL: sign-in and the API.
 * A same-origin navigation the router took for itself would only move the
 * address bar, so these go to the browser. Keep in step with the paths
 * src/app/sw.js passes through, which cannot import this.
 */
function serverOwned(url: URL): boolean {
  return /^\/(auth|api)\//.test(url.pathname);
}

/** Marks a navigation that loads a new document (loadPage). */
const FRESH_LOAD = 'fresh-load';

let handler: RouteHandler | null = null;
/**
 * Set by goto({force}) and read by the very next run. A field rather than
 * an argument because the trip in between belongs to the browser: goto
 * hands the URL to the Navigation API, which hands a navigate event back,
 * and nothing of ours rides along.
 */
let forceNext = false;

/**
 * Run the handler, and let a failure stop here.
 *
 * Nothing above this is in a position to handle one. A navigation's caller
 * is usually a click handler with nowhere to put a rejection, and a back
 * gesture has no caller at all — so rethrowing only chose where the
 * complaint surfaced: the Navigation API path would reject out of
 * intercept()'s handler as an unhandled rejection, while the popstate path
 * swallowed it.
 *
 * Telling the player is the handler's job, and it takes it (main.ts's
 * routeSafely puts the failure on the page with a way back to the menu) —
 * this catch is the backstop for a handler that throws on its way to
 * doing so. Nothing but a log belongs here: the page is already torn down
 * by the time a screen fails, and a router that drew its own apology
 * would draw it over whatever the handler had just managed to say.
 */
async function run(): Promise<void> {
  const force = forceNext;
  forceNext = false;
  try {
    await handler?.({force});
  } catch (err) {
    console.error('[router] the screen failed to come up:', err);
  }
}

/**
 * Wire the router up, once, at boot. `onRoute` is called for every screen
 * change from here on — ours and the browser's back/forward alike — and is
 * expected to read `location` and put the right thing on the page.
 */
export function startRouter(onRoute: RouteHandler): void {
  handler = onRoute;
  const nav = navigationApi();
  if (nav) {
    nav.addEventListener('navigate', event => {
      const e = event as NavigateEventLike;
      // Anything that is not "same page, different screen" belongs to the
      // browser. A reload especially: it is the recovery path the GPU-loss
      // handler and the service worker swap both rely on, and intercepting
      // it would quietly turn a deliberate fresh start into a soft one.
      if (
        !e.canIntercept ||
        e.hashChange ||
        e.downloadRequest !== null ||
        e.formData
      )
        return;
      if (e.navigationType === 'reload' || e.info === FRESH_LOAD) return;
      const to = new URL(e.destination.url);
      if (to.origin !== location.origin || serverOwned(to)) return;
      e.intercept({handler: run});
    });
    return;
  }
  // No Navigation API: pushState moves the URL and popstate is how the
  // back gesture arrives. Same two jobs, more seams.
  window.addEventListener('popstate', () => void run());
}

/**
 * The parameters that say how the whole session looks rather than which
 * screen is up, so a screen change keeps them: `?look=print` asked for on
 * the menu is still asked for in the mission started from it.
 */
const SESSION_PARAMS = ['look'];

/**
 * `url` with the session's parameters from `from` (a query string) added,
 * where `url` does not set them itself.
 */
export function keepSession(url: string, from: string): string {
  // A fragment alone stays on this very address, session and all.
  if (url.startsWith('#')) return url;
  const cut = url.indexOf('#');
  const [head, hash] =
    cut < 0 ? [url, ''] : [url.slice(0, cut), url.slice(cut)];
  const query = head.indexOf('?');
  const own = new URLSearchParams(query < 0 ? '' : head.slice(query));
  const kept = new URLSearchParams(from);
  const add = new URLSearchParams();
  for (const name of SESSION_PARAMS) {
    const value = kept.get(name);
    if (value !== null && !own.has(name)) add.set(name, value);
  }
  if (add.size === 0) return url;
  const join = query < 0 ? '?' : query === head.length - 1 ? '' : '&';
  return `${head}${join}${add}${hash}`;
}

/**
 * Go to a screen, in this document. `url` is a query string or path — the
 * same string that used to be assigned to `location`. The session's
 * parameters (SESSION_PARAMS) come along.
 */
export function goto(rawUrl: string, opts: {force?: boolean} = {}): void {
  const url = keepSession(rawUrl, location.search);
  const force = opts.force === true;
  forceNext = force;
  // "Again" replaces rather than pushes: the match being restarted is not a
  // place the player came from, and a Play again pressed five times should
  // still leave Back meaning the menu.
  const mode = force ? 'replace' : 'push';
  const nav = navigationApi();
  if (nav) {
    // Both promises reject when a navigation is superseded or aborted —
    // a second click while the first screen is still building — and
    // neither is anyone's to await here.
    const {committed, finished} = nav.navigate(url, {history: mode});
    void committed.catch(() => undefined);
    void finished.catch(() => undefined);
    return;
  }
  if (mode === 'replace') history.replaceState(null, '', url);
  else history.pushState(null, '', url);
  void run();
}

/**
 * Load `url` as a new document, which the router leaves to the browser: for
 * a page that must start over, such as one just signed in. Without the
 * Navigation API nothing intercepts a plain assignment.
 */
export function loadPage(url: string | URL): void {
  const nav = navigationApi();
  if (!nav) {
    location.assign(url);
    return;
  }
  const {committed, finished} = nav.navigate(String(url), {info: FRESH_LOAD});
  void committed.catch(() => undefined);
  void finished.catch(() => undefined);
}

/**
 * Hear of every change of the address within this document: a link to a
 * fragment, a room naming itself, Back and Forward. For a screen that shows
 * different faces by its address. Returns what stops it.
 */
export function onAddressChange(heard: () => void): () => void {
  const nav = navigationApi();
  if (nav) {
    nav.addEventListener('currententrychange', heard);
    return () => nav.removeEventListener('currententrychange', heard);
  }
  window.addEventListener('popstate', heard);
  window.addEventListener('hashchange', heard);
  return () => {
    window.removeEventListener('popstate', heard);
    window.removeEventListener('hashchange', heard);
  };
}

/** Whether the entry before this one is `url`, so that going back leads
 * there. False where the browser does not say. */
export function cameFrom(url: string): boolean {
  const nav = navigationApi();
  const before = nav?.entries()[(nav.currentEntry?.index ?? 0) - 1];
  // An empty fragment is the same place as none.
  const bare = (u: string): string => u.replace(/#$/, '');
  return (
    !!before?.url && bare(before.url) === bare(new URL(url, location.href).href)
  );
}

/**
 * For a link that leads back to where the player most likely came from. If
 * the entry before this one is that very place, go back to it, so that
 * Forward still leads here; otherwise leave the click to the link.
 */
export function backClick(
  e: MouseEvent & {currentTarget: HTMLAnchorElement},
): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return;
  if (!cameFrom(e.currentTarget.href)) return;
  e.preventDefault();
  history.back();
}

/**
 * Hand a plain left click on an anchor to the router, and leave every
 * other click to the browser.
 *
 * An in-document link is a real `<a href>` on purpose: middle-click opens
 * a tab, right-click copies the address, and a modified click does
 * whatever that modifier means on this platform. Only the unmodified
 * primary click is ours to take, and taking it is what makes the
 * navigation cost no document under the pushState fallback, which
 * intercepts nothing on its own.
 *
 * `before` runs between the preventDefault and the navigation, for the
 * callers that have something to hand back first — the start menu
 * releases its live backdrop, which the next screen wants the GPU for.
 *
 * The url is passed per call rather than captured when the handler is
 * built: an anchor's href is a prop, and props move.
 */
export function routeClick(
  e: MouseEvent,
  url: string,
  before?: () => void,
): void {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)
    return;
  e.preventDefault();
  before?.();
  goto(url);
}

/** True where a screen change costs no document. Only for telling the
 * player what to expect — every path works either way. */
export function inDocumentNavigation(): boolean {
  return navigationApi() !== null || typeof history.pushState === 'function';
}
