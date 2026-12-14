import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Me} from '../protocol/account.ts';

const GUEST: Me = {signedIn: false, canSignIn: true};
const KENJI: Me = {signedIn: true, id: 'k1', name: 'Kenji'};

/** A browser's storage, as far as the store uses it. */
class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

const denied = (): never => {
  throw new DOMException('denied', 'SecurityError');
};

/** Storage where site data is blocked: every touch throws. */
const DENIED = {getItem: denied, setItem: denied, removeItem: denied};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** What /api/me answers, in turn: a Me, a status, or a network failure.
 * Past the last, it never answers. */
type Answer = Me | number | 'offline';

interface Stores {
  local: MemoryStorage | typeof DENIED;
  session: MemoryStorage;
}

function stores(active?: string): {
  local: MemoryStorage;
  session: MemoryStorage;
} {
  const local = new MemoryStorage();
  if (active !== undefined) local.setItem('active-account', active);
  return {local, session: new MemoryStorage()};
}

/** A fresh page whose /api/me gives these answers; its storage is shared
 * with any other page given the same stores. */
async function page(answers: Answer[], stores: Stores) {
  const asked = vi.fn((url: string, init?: RequestInit) => {
    expect(url).toBe('/api/me');
    const answer = answers.shift();
    if (answer === undefined) {
      return new Promise<Response>((_, fail) =>
        init?.signal?.addEventListener('abort', () =>
          fail(init.signal?.reason),
        ),
      );
    }
    if (answer === 'offline') return Promise.reject(new TypeError('offline'));
    if (typeof answer === 'number')
      return Promise.resolve(new Response('no', {status: answer}));
    return Promise.resolve(Response.json(answer));
  });
  const reload = vi.fn();
  vi.stubGlobal('fetch', asked);
  vi.stubGlobal('localStorage', stores.local);
  vi.stubGlobal('sessionStorage', stores.session);
  vi.stubGlobal('location', {reload});
  vi.resetModules();
  return {store: await import('./activeAccount.ts'), asked, reload};
}

/** Every message on the switch channel from now on. */
function listen(): {heard: unknown[]; close: () => void} {
  const heard: unknown[] = [];
  const channel = new BroadcastChannel('active-account');
  channel.onmessage = e => heard.push(e.data);
  return {heard, close: () => channel.close()};
}

const settle = () => new Promise(go => setTimeout(go, 20));

/** An origin's private file system holding a staged replay, which takes
 * its time to delete. Answers the names still in it. */
function opfs(): Set<string> {
  const entries = new Set(['replay-scratch']);
  const root = {
    async removeEntry(name: string): Promise<void> {
      await settle();
      if (!entries.delete(name)) throw new DOMException(name, 'NotFoundError');
    },
  };
  vi.stubGlobal('navigator', {storage: {getDirectory: async () => root}});
  return entries;
}

/** Whether a promise has settled by now. */
async function settled(p: Promise<unknown>): Promise<boolean> {
  let done = false;
  p.then(
    () => (done = true),
    () => (done = true),
  );
  for (let i = 0; i < 5; i++) await settle();
  return done;
}

describe('the key account data is kept under', () => {
  it("is the account's own when signed in, and bare for a guest, known without asking", async () => {
    const kenji = await page([], stores('k1'));
    expect(kenji.store.accountKey('k')).toBe('u:k1:k');
    const guest = await page([], stores());
    expect(guest.store.accountKey('k')).toBe('k');
    expect(kenji.asked).not.toHaveBeenCalled();
    expect(guest.asked).not.toHaveBeenCalled();
  });

  it('is bare where storage is denied', async () => {
    const {store} = await page([], {local: DENIED, session: stores().session});
    expect(store.accountKey('k')).toBe('k');
  });
});

describe('the server confirming the account', () => {
  it('changes nothing when it agrees, or has no accounts at all', async () => {
    const {heard, close} = listen();
    const cases: [Answer, string | undefined, Me | null][] = [
      [KENJI, 'k1', KENJI],
      [GUEST, undefined, GUEST],
      [404, undefined, null],
    ];
    for (const [answer, active, me] of cases) {
      const shared = stores(active);
      shared.session.setItem('serf-load-pending', 'a world');
      const {store, reload} = await page([answer], shared);
      expect(await store.activeAccount()).toEqual(me);
      expect(shared.session.getItem('serf-load-pending')).toBe('a world');
      expect(shared.local.getItem('active-account')).toBe(active ?? null);
      expect(reload).not.toHaveBeenCalled();
    }
    await settle();
    expect(heard).toEqual([]);
    close();
  });

  it("takes the server's word when it names another: clears, notes, tells the tabs, reloads", async () => {
    const {heard, close} = listen();
    // Back from Google as Kenji, on a page that ran as a guest.
    const shared = stores();
    shared.session.setItem('serf-load-pending', 'a guest world');
    const scratch = opfs();
    const {store, reload} = await page([KENJI], shared);
    expect(await settled(store.activeAccount())).toBe(false);
    expect(scratch.size).toBe(0);
    expect(shared.session.getItem('serf-load-pending')).toBeNull();
    expect(shared.local.getItem('active-account')).toBe('k1');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(heard).toEqual(['k1']);
    close();
  });

  it('signs a page out whose session ended', async () => {
    const shared = stores('k1');
    const {store, reload} = await page([GUEST], shared);
    expect(await settled(store.activeAccount())).toBe(false);
    expect(shared.local.getItem('active-account')).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never reloads where the account cannot be noted, which would be forever', async () => {
    const {store, reload} = await page([KENJI], {
      local: DENIED,
      session: stores().session,
    });
    expect(await store.activeAccount()).toEqual(KENJI);
    expect(reload).not.toHaveBeenCalled();
  });

  it('is not guessed at when the server cannot say, and is asked again', async () => {
    const shared = stores('k1');
    const {store, asked, reload} = await page(
      ['offline', 503, 429, 401, KENJI],
      shared,
    );
    for (let i = 0; i < 4; i++) {
      await expect(store.activeAccount()).rejects.toThrow();
    }
    expect(await store.activeAccount()).toEqual(KENJI);
    expect(await store.activeAccount()).toEqual(KENJI);
    expect(asked).toHaveBeenCalledTimes(5);
    expect(shared.local.getItem('active-account')).toBe('k1');
    expect(reload).not.toHaveBeenCalled();
  });

  it('gives up on a server that does not answer in time', async () => {
    vi.useFakeTimers();
    const {store} = await page([], stores('k1'));
    const failed = expect(store.activeAccount()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5000);
    await failed;
  });
});

describe('a switch of account', () => {
  it('clears the short-lived stores before it settles, notes the account and tells every other tab, which reloads', async () => {
    const shared = stores('k1');
    const other = await page([], shared);
    const stop = other.store.followAccountSwitches();
    const {heard, close} = listen();
    shared.session.setItem('serf-load-pending', 'a world');
    const scratch = opfs();

    const me = await page([], shared);
    // The other tab's page is the one that reloads.
    vi.stubGlobal('location', {reload: other.reload});
    expect(await me.store.switchAccount(null)).toBe(true);
    // Cleared by the time the switch settles, which is when the page
    // reloads: the next account never sees the staged replay.
    expect(scratch.size).toBe(0);
    expect(shared.session.getItem('serf-load-pending')).toBeNull();
    expect(shared.local.getItem('active-account')).toBeNull();
    await settle();
    await settle();
    expect(heard).toEqual([null]);
    expect(other.reload).toHaveBeenCalledTimes(1);
    stop();
    close();
  });

  it('is not followed by the tab that made it, which goes where it means to on its own', async () => {
    const me = await page([], stores('k1'));
    const stop = me.store.followAccountSwitches();
    const {heard, close} = listen();
    expect(await me.store.switchAccount(null)).toBe(true);
    await settle();
    await settle();
    // The other tabs were told; this one did not reload over its own
    // navigation (a sign-up's landing on its return path).
    expect(heard).toEqual([null]);
    expect(me.reload).not.toHaveBeenCalled();
    stop();
    close();
  });
});
