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

afterEach(() => vi.unstubAllGlobals());

/** What /api/me answers, in turn: a Me, a status, or a network failure. */
type Answer = Me | number | 'offline';

/** A fresh page whose /api/me gives these answers; its storage is `local`
 * and `session`, shared with any other page given the same ones. */
async function page(
  answers: Answer[],
  stores: {local: MemoryStorage; session: MemoryStorage},
) {
  const asked = vi.fn((url: string) => {
    expect(url).toBe('/api/me');
    const answer = answers.shift();
    if (answer === undefined) throw new Error('asked once too often');
    if (answer === 'offline') return Promise.reject(new TypeError('offline'));
    if (typeof answer === 'number')
      return Promise.resolve(new Response('no', {status: answer}));
    return Promise.resolve(Response.json(answer));
  });
  vi.stubGlobal('fetch', asked);
  vi.stubGlobal('localStorage', stores.local);
  vi.stubGlobal('sessionStorage', stores.session);
  vi.resetModules();
  return {store: await import('./activeAccount.ts'), asked};
}

function stores() {
  return {local: new MemoryStorage(), session: new MemoryStorage()};
}

/** Every message on the switch channel from now on. */
function listen(): {heard: unknown[]; close: () => void} {
  const heard: unknown[] = [];
  const channel = new BroadcastChannel('serf-account');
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

describe('the key account data is kept under', () => {
  it("is the account's own when signed in, and bare for a guest", async () => {
    expect(await (await page([KENJI], stores())).store.accountKey('k')).toBe(
      'u:k1:k',
    );
    expect(await (await page([GUEST], stores())).store.accountKey('k')).toBe(
      'k',
    );
  });

  it('is bare where the server has no accounts at all', async () => {
    expect(await (await page([404], stores())).store.accountKey('k')).toBe('k');
  });

  it('is none while nobody can say who is signed in, and asked again', async () => {
    const {store, asked} = await page(
      ['offline', 503, 429, 401, KENJI],
      stores(),
    );
    for (let i = 0; i < 4; i++) expect(await store.accountKey('k')).toBeNull();
    expect(await store.accountKey('k')).toBe('u:k1:k');
    expect(await store.accountKey('k')).toBe('u:k1:k');
    expect(asked).toHaveBeenCalledTimes(5);
  });

  it('is none when the server does not answer in time', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_, fail) =>
            init.signal?.addEventListener('abort', () =>
              fail(init.signal?.reason),
            ),
          ),
      ),
    );
    vi.stubGlobal('localStorage', new MemoryStorage());
    vi.useFakeTimers();
    try {
      vi.resetModules();
      const store = await import('./activeAccount.ts');
      const key = store.accountKey('k');
      await vi.advanceTimersByTimeAsync(5000);
      expect(await key).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a switch of account', () => {
  it('clears the short-lived stores and tells every other tab, which reloads', async () => {
    const shared = stores();
    const scratch = opfs();
    const other = await page([], shared);
    const reload = vi.fn();
    vi.stubGlobal('location', {reload});
    const stop = other.store.followAccountSwitches();
    const {heard, close} = listen();
    shared.session.setItem('serf-load-pending', 'a world');

    const me = await page([], shared);
    await me.store.switchAccount('');
    // Cleared by the time the switch settles, which is when the page
    // reloads: the next account never sees the staged replay.
    expect(scratch.size).toBe(0);
    expect(shared.session.getItem('serf-load-pending')).toBeNull();
    await settle();
    await settle();
    expect(heard).toEqual(['']);
    expect(shared.local.getItem('serf-account')).toBe('');
    expect(reload).toHaveBeenCalledTimes(1);
    stop();
    close();
  });

  it('is noticed by a page back from signing in, and only then', async () => {
    const {heard, close} = listen();
    const shared = stores();
    // A first visit only notes who it is.
    await (await page([GUEST], shared)).store.activeAccount();
    expect(shared.local.getItem('serf-account')).toBe('');
    // The same again is no switch.
    await (await page([GUEST], shared)).store.activeAccount();
    await settle();
    expect(heard).toEqual([]);
    // Back from Google as Kenji: a switch, done before the page learns who
    // it is (it routes only then), so no screen reads the guest's stores.
    shared.session.setItem('serf-load-pending', 'a guest world');
    const scratch = opfs();
    await (await page([KENJI], shared)).store.activeAccount();
    expect(scratch.size).toBe(0);
    expect(shared.session.getItem('serf-load-pending')).toBeNull();
    expect(shared.local.getItem('serf-account')).toBe('k1');
    await settle();
    expect(heard).toEqual(['k1']);
    close();
  });

  it("clears what may be a guest's when an account finds no record of the last one, telling no tab", async () => {
    const {heard, close} = listen();
    const guest = stores();
    guest.session.setItem('serf-load-pending', 'a guest world');
    await (await page([GUEST], guest)).store.activeAccount();
    expect(guest.session.getItem('serf-load-pending')).toBe('a guest world');

    const kenji = stores();
    kenji.session.setItem('serf-load-pending', 'a guest world');
    const scratch = opfs();
    await (await page([KENJI], kenji)).store.activeAccount();
    expect(scratch.size).toBe(0);
    expect(kenji.session.getItem('serf-load-pending')).toBeNull();
    expect(kenji.local.getItem('serf-account')).toBe('k1');
    await settle();
    expect(heard).toEqual([]);
    close();
  });

  it('is not guessed at when the server cannot say who is signed in', async () => {
    const {heard, close} = listen();
    const shared = stores();
    shared.local.setItem('serf-account', 'k1');
    await expect(
      (await page(['offline'], shared)).store.activeAccount(),
    ).rejects.toThrow();
    await settle();
    expect(heard).toEqual([]);
    expect(shared.local.getItem('serf-account')).toBe('k1');
    close();
  });
});
