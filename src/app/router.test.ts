import {afterEach, describe, expect, it, vi} from 'vitest';
import {keepSession} from './router';

/**
 * The router itself is DOM plumbing (a Navigation API listener, or
 * pushState and popstate) and is exercised in a browser. What is checked
 * here is the rule it exists to serve: which URLs name the same screen.
 *
 * That rule carries the whole design. Every screen change now happens in
 * one document, so a navigation is no longer self-evidently a fresh start —
 * and the menu moves its own address bar constantly, writing the room code
 * in as the relay names it. Both pushState and replaceState arrive at the
 * router as navigations, so without this the council would tear itself down
 * and rebuild the moment it learned its own code.
 */

/** A hand-copy of main.ts's list: this file tests the rule, not the
 * module — importing main.ts would boot the app. Keep the two in step;
 * a param missing here is a launch the rule below sends to the menu. */
const LAUNCH_PARAMS = [
  'mp',
  'ai',
  'players',
  'seed',
  'size',
  'skipMenu',
  'mission',
  'replay',
  'rewatch',
  'uploaded',
  'load',
];

/** The rule under test, over a URL rather than `location` — the same
 * expression main.ts routes on. The path comes first there for the two
 * screens named by one, so it comes first here. */
function screenKey(
  search: string,
  loadPending = false,
  pathname = '/',
): string {
  if (pathname === '/docs' || pathname.startsWith('/docs/')) return 'docs';
  if (pathname === '/all-replays') return `all-replays:${search}`;
  const params = new URLSearchParams(search);
  const chosen = LAUNCH_PARAMS.some(k => params.has(k)) || loadPending;
  if (!chosen || params.get('mp') !== null) return 'menu';
  return `match:${search}`;
}

describe('which screen a URL names', () => {
  it('sends a bare URL to the menu', () => {
    expect(screenKey('')).toBe('menu');
  });

  it('keeps the council on the menu, room code and all', () => {
    // The council is a menu screen whose URL moves under it. If these
    // parted ways, naming the room would unmount the room.
    expect(screenKey('?mp=ABCD')).toBe('menu');
    expect(screenKey('?mp=ABCD')).toBe(screenKey('?mp=WXYZ'));
    expect(screenKey('?mp=ABCD&open=0')).toBe(screenKey(''));
  });

  it('treats every launch as its own screen', () => {
    expect(screenKey('?ai=2&seed=1')).toBe('match:?ai=2&seed=1');
    expect(screenKey('?mission=first-camp')).not.toBe(
      screenKey('?mission=the-raid'),
    );
    expect(screenKey('?replay=a.json')).not.toBe(screenKey('?replay=b.json'));
  });

  it('names the end card’s rewatch a match, not the menu', () => {
    // ?rewatch carries no value — the scratch slot holds one recording —
    // so the rule has to read it as a launch by its presence alone, or
    // "Watch replay" would land back on the start screen.
    expect(screenKey('?rewatch')).toBe('match:?rewatch');
    expect(screenKey('?rewatch')).not.toBe(screenKey(''));
    // And it is its own screen: a rewatch asked for while a replay from
    // the shelf is playing is a different recording.
    expect(screenKey('?rewatch')).not.toBe(screenKey('?replay=a.json'));
  });

  it('names an uploaded replay a match of its own', () => {
    // A recording fetched from the server is a launch like any other, and
    // one id is not another: without the param in the list, a link to the
    // shelf's "Watch" would land on the start screen.
    expect(screenKey('?uploaded=20260101-000000000-abcdef')).toBe(
      'match:?uploaded=20260101-000000000-abcdef',
    );
    expect(screenKey('?uploaded=a')).not.toBe(screenKey('?uploaded=b'));
    // A match's key is its whole query string, so the shelf's ?key= riding
    // along makes a screen of its own — harmless, since the two URLs are
    // only ever arrived at one at a time.
    expect(screenKey('?uploaded=a&key=s')).not.toBe(screenKey('?uploaded=a'));
  });

  it('lets the two path-named screens win over the query', () => {
    // The shelf and the field guide are places a link points at. A launch
    // param left in the query — or the ?key= the shelf itself carries —
    // must not turn either of them into a match.
    expect(screenKey('', false, '/all-replays')).toBe('all-replays:');
    expect(screenKey('?ai=2', false, '/all-replays')).toBe('all-replays:?ai=2');
    expect(screenKey('?ai=2', true, '/docs')).toBe('docs');
  });

  it('parts one shelf from another', () => {
    // Unlike the field guide, the shelf's query is not decoration: ?key=
    // decides whether it can be read and ?relay= decides whose it is, and
    // the page reads both once as it mounts. Keyed on the path alone, a
    // back gesture between two of these would remount nothing and leave
    // the previous address's rows on screen.
    expect(screenKey('?key=a', false, '/all-replays')).not.toBe(
      screenKey('?key=b', false, '/all-replays'),
    );
    expect(
      screenKey('?relay=ws://127.0.0.1:1', false, '/all-replays'),
    ).not.toBe(screenKey('?relay=ws://127.0.0.1:2', false, '/all-replays'));
    // ...but the guide's is: page turns there are same-key navigations on
    // purpose, so one preview renderer survives twenty clicks.
    expect(screenKey('?x=1', false, '/docs')).toBe(
      screenKey('?x=2', false, '/docs'),
    );
  });

  it('parts a match from the menu', () => {
    expect(screenKey('?ai=2')).not.toBe(screenKey(''));
  });

  it('reads a pending save as a launch', () => {
    // Load save stashes the world and navigates; the URL it lands on is a
    // match even before its parameters say so.
    expect(screenKey('', true)).toBe('match:');
    expect(screenKey('', false)).toBe('menu');
  });

  it('calls the same match the same screen', () => {
    // What makes routing idempotent: arriving at the URL already showing
    // is not a reason to rebuild a world. Play again asks for that
    // explicitly instead (goto's `force`), which is why it cannot be
    // inferred from the URL.
    expect(screenKey('?ai=2&seed=1')).toBe(screenKey('?ai=2&seed=1'));
  });
});

describe('what a screen change keeps of the address', () => {
  it('keeps ?look=print into a mission started from the menu', () => {
    expect(keepSession('?mission=other-peoples-rice', '?look=print')).toBe(
      '?mission=other-peoples-rice&look=print',
    );
  });

  it('keeps it on the way back to the menu', () => {
    expect(keepSession('/', '?mission=the-raid&look=print')).toBe(
      '/?look=print',
    );
    expect(keepSession('/all-replays?key=k#top', '?look=print')).toBe(
      '/all-replays?key=k&look=print#top',
    );
  });

  it('leaves the rest of the old address behind', () => {
    // A launch parameter carried over would start the wrong screen.
    expect(keepSession('/', '?mission=the-raid&seed=3')).toBe('/');
    expect(keepSession('?rewatch', '?replay=a.json&look=print')).toBe(
      '?rewatch&look=print',
    );
  });

  it('lets the new address say its own look', () => {
    expect(keepSession('?ai=1&look=plain', '?look=print')).toBe(
      '?ai=1&look=plain',
    );
  });

  it('leaves a fragment alone, which keeps the address it is on', () => {
    expect(keepSession('#multiplayer', '?look=print')).toBe('#multiplayer');
  });
});

describe('the router', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** A Navigation API that hands one push navigation to the listener and
   * says whether the router took it. */
  async function takes(destination: string, info?: unknown): Promise<boolean> {
    vi.resetModules();
    const navigation = new EventTarget();
    vi.stubGlobal('window', {navigation});
    vi.stubGlobal('location', new URL('https://fireandrice.app/'));
    const {startRouter} = await import('./router');
    startRouter(async () => {});
    let taken = false;
    const event = Object.assign(new Event('navigate'), {
      canIntercept: true,
      hashChange: false,
      downloadRequest: null,
      formData: null,
      navigationType: 'push',
      info,
      destination: {url: new URL(destination, 'https://fireandrice.app/').href},
      intercept: () => {
        taken = true;
      },
    });
    navigation.dispatchEvent(event);
    return taken;
  }

  it('leaves sign-in and the API to the server', async () => {
    // Taken, sign-in only moved the address bar to /auth/google.
    expect(await takes('/auth/google?return=%2F')).toBe(false);
    expect(await takes('/api/me')).toBe(false);
  });

  it('leaves a fresh load of a screen to the browser', async () => {
    // How a page just signed up lands on its return path as the account.
    const navigate = vi.fn(() => ({
      committed: Promise.resolve(),
      finished: Promise.resolve(),
    }));
    vi.stubGlobal('window', {navigation: {navigate}});
    vi.resetModules();
    const {loadPage} = await import('./router');
    loadPage('/?mp=ABCDE');
    const [[url, opts]] = navigate.mock.calls as unknown as [
      [string, {info: unknown}],
    ];
    expect(url).toBe('/?mp=ABCDE');
    expect(await takes(url, opts.info)).toBe(false);
  });

  it('takes a screen of its own', async () => {
    expect(await takes('/?mp=1')).toBe(true);
    expect(await takes('/editor')).toBe(true);
  });
});
