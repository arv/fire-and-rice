import {afterEach, describe, expect, it, vi} from 'vitest';
import {webLocks} from '../platform/webLocksMock.ts';
import type {Me} from '../protocol/account.ts';
import type {CampaignBody, SettingsBody} from '../protocol/sync.ts';

const KENJI: Me = {signedIn: true, id: 'k1', name: 'Kenji'};
const VIEW = 'serf-view';
const AUDIO = 'serf-audio';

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

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** The account's server, as the sync routes behave: rows by key and
 * mission, and every request it was sent, in order. `down` makes every
 * request fail as a network failure does; `status` answers every request
 * with it instead. */
class Server {
  settings = new Map<string, string>();
  missions = new Set<string>();
  asked: string[] = [];
  down = false;
  status: number | null = null;
  /** Paths the server refuses for good, as it does a value too large. */
  refuse = new Set<string>();
  /** Called as a PUT arrives, before it is answered. */
  onPut: (path: string) => void = () => {};
  /** Who /api/me says is signed in. */
  me: Me = KENJI;
  /** What /api/me waits on before it answers. */
  meAnswers: Promise<void> = Promise.resolve();

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const method = init.method ?? 'GET';
    if (url === '/api/me') {
      await this.meAnswers;
      return Response.json(this.me);
    }
    this.asked.push(`${method} ${url}`);
    if (this.down) throw new TypeError('offline');
    if (this.status !== null) return new Response(null, {status: this.status});
    const headers = new Headers(init.headers);
    expect(headers.get('x-account')).toBe('k1');
    const setting = /^\/api\/settings\/(.+)$/.exec(url);
    const mission = /^\/api\/campaign\/(.+)$/.exec(url);
    if (method === 'PUT') this.onPut(url);
    if (this.refuse.has(url)) return new Response(null, {status: 413});
    if (setting && method === 'PUT') {
      this.settings.set(setting[1]!, init.body as string);
      return new Response(null, {status: 204});
    }
    if (mission && method === 'PUT') {
      if (mission[1] === 'unknown') return new Response(null, {status: 404});
      this.missions.add(mission[1]!);
      return new Response(null, {status: 204});
    }
    if (url === '/api/settings') {
      const body: SettingsBody = {
        settings: [...this.settings].map(([key, value]) => ({
          key,
          value,
          updatedAt: 1,
        })),
      };
      return Response.json(body);
    }
    if (url.startsWith('/api/files?')) {
      // No saved games: their sync has its own tests (fileSync.test.ts).
      return Response.json({rows: [], seq: 0, more: false});
    }
    if (url === '/api/campaign') {
      const body: CampaignBody = {
        missions: [...this.missions].map(mission => ({mission, doneAt: 1})),
      };
      return Response.json(body);
    }
    return new Response(null, {status: 404});
  };
}

/** A fresh page signed in as `active` (null for a guest), over this
 * storage and server. */
async function page(
  server: Server,
  local = new MemoryStorage(),
  active: string | null = 'k1',
) {
  if (active !== null) local.setItem('active-account', active);
  const reload = vi.fn();
  type Listener = (event?: unknown) => void;
  const listeners = new Map<string, Set<Listener>>();
  const fire = (type: string, event?: unknown) => {
    for (const fn of listeners.get(type) ?? []) fn(event);
  };
  vi.stubGlobal('fetch', vi.fn(server.fetch));
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('sessionStorage', new MemoryStorage());
  vi.stubGlobal('location', {reload, search: ''});
  vi.stubGlobal('navigator', {locks: webLocks()});
  vi.stubGlobal('addEventListener', (type: string, fn: Listener) => {
    listeners.set(type, (listeners.get(type) ?? new Set()).add(fn));
  });
  vi.stubGlobal('removeEventListener', (type: string, fn: Listener) =>
    listeners.get(type)?.delete(fn),
  );
  vi.resetModules();
  return {
    local,
    reload,
    online: () => fire('online'),
    /** Another tab wrote `key` (null: cleared the store) in `area`. */
    storage: (key: string | null, area: unknown = local) =>
      fire('storage', {key, storageArea: area}),
    sync: await import('./sync.ts'),
    store: await import('./syncStore.ts'),
    view: await import('./viewSettings.ts'),
    audio: await import('../audio/settings.ts'),
    campaign: await import('./campaignProgress.ts'),
    guest: await import('./guestData.ts'),
  };
}

/** The settings a page's store owes the server. */
const dirtyKeys = (p: {store: {dirtySettings(): {key: string}[]}}): string[] =>
  p.store.dirtySettings().map(d => d.key);

const view = (local: MemoryStorage, prefix = 'u:k1:'): unknown =>
  JSON.parse(local.getItem(`${prefix}${VIEW}`) ?? 'null');

describe('pushing', () => {
  it('keeps a setting’s mark through a failed push, and clears it once taken', async () => {
    const server = new Server();
    const p = await page(server);
    p.view.changeViewSettings({captureMouse: false});
    expect(dirtyKeys(p)).toEqual([VIEW]);

    server.down = true;
    expect(await p.sync.syncNow()).toBe('failed');
    expect(dirtyKeys(p)).toEqual([VIEW]);
    server.down = false;
    server.status = 503;
    expect(await p.sync.syncNow()).toBe('failed');
    expect(dirtyKeys(p)).toEqual([VIEW]);
    server.status = null;

    // A reload in between: the mark is in storage, not in the page.
    const again = await page(server, p.local);
    expect(dirtyKeys(again)).toEqual([VIEW]);
    expect(await again.sync.syncNow()).toBe('done');
    expect(dirtyKeys(again)).toEqual([]);
    expect(JSON.parse(server.settings.get(VIEW)!)).toMatchObject({
      captureMouse: false,
    });
  });

  it('keeps a won mission queued through a failed push', async () => {
    const server = new Server();
    const p = await page(server);
    p.campaign.markMissionComplete('valley');
    server.down = true;
    expect(await p.sync.syncNow()).toBe('failed');
    expect(p.store.queuedMissions()).toEqual(['valley']);
    server.down = false;
    expect(await p.sync.syncNow()).toBe('done');
    expect(p.store.queuedMissions()).toEqual([]);
    expect([...server.missions]).toEqual(['valley']);
  });

  it('keeps a mark where the setting changed again while it was sent', async () => {
    const server = new Server();
    const p = await page(server);
    p.view.changeViewSettings({captureMouse: false});
    server.onPut = () => {
      server.onPut = () => {};
      p.view.changeViewSettings({showFps: true});
    };
    await p.sync.syncNow();
    // The newer value is still owed, and the pull did not undo it.
    expect(JSON.parse(server.settings.get(VIEW)!)).toMatchObject({
      captureMouse: false,
      showFps: false,
    });
    expect(dirtyKeys(p)).toEqual([VIEW]);
    expect(p.view.viewSettings()).toMatchObject({
      captureMouse: false,
      showFps: true,
    });
    await p.sync.syncNow();
    expect(JSON.parse(server.settings.get(VIEW)!)).toMatchObject({
      captureMouse: false,
      showFps: true,
    });
    expect(dirtyKeys(p)).toEqual([]);
  });

  it('queues no mission the campaign does not define', async () => {
    const server = new Server();
    const p = await page(server);
    p.store.queueMission('unknown');
    p.campaign.markMissionComplete('lean');
    expect(p.store.queuedMissions()).toEqual(['lean']);
    expect(await p.sync.syncNow()).toBe('done');
    expect(p.store.queuedMissions()).toEqual([]);
    expect([...server.missions]).toEqual(['lean']);
  });

  it('replaces a value the server refuses for good with the account’s', async () => {
    const server = new Server();
    server.settings.set(VIEW, JSON.stringify({captureMouse: false}));
    server.refuse.add(`/api/settings/${VIEW}`);
    const p = await page(server);
    p.view.changeViewSettings({showFps: true});
    p.campaign.markMissionComplete('lean');
    expect(await p.sync.syncNow()).toBe('done');
    // Not sent again and again: the account's value took its place.
    expect(dirtyKeys(p)).toEqual([]);
    expect(p.view.viewSettings()).toMatchObject({
      captureMouse: false,
      showFps: false,
    });
    expect(view(p.local)).toEqual({captureMouse: false});
    // And the rest went on.
    expect([...server.missions]).toEqual(['lean']);
  });

  it('keeps each tab’s marks: one mark is one key', async () => {
    const server = new Server();
    const local = new MemoryStorage();
    const a = await page(server, local);
    a.view.changeViewSettings({captureMouse: false});
    a.campaign.markMissionComplete('valley');
    const b = await page(server, local);
    b.audio.changeAudioSettings({muted: true});
    b.campaign.markMissionComplete('lean');
    expect(dirtyKeys(b).sort()).toEqual([AUDIO, VIEW]);
    expect(b.store.queuedMissions()).toEqual(['valley', 'lean']);
    expect(
      [...local.items.keys()].filter(k => k.includes('sync-')).sort(),
    ).toEqual([
      `u:k1:sync-dirty:${AUDIO}`,
      `u:k1:sync-dirty:${VIEW}`,
      'u:k1:sync-won:lean',
      'u:k1:sync-won:valley',
    ]);
  });
});

describe('push, then pull', () => {
  it('sends everything owed before asking for anything', async () => {
    const server = new Server();
    const p = await page(server);
    p.view.changeViewSettings({captureMouse: false});
    p.audio.changeAudioSettings({volume: 0.1});
    p.campaign.markMissionComplete('valley');
    await p.sync.syncNow();
    const firstGet = server.asked.findIndex(a => a.startsWith('GET'));
    const lastPut = server.asked.findLastIndex(a => a.startsWith('PUT'));
    expect(lastPut).toBe(2);
    expect(firstGet).toBe(3);
  });

  it('pulls nothing when a push did not get through', async () => {
    const server = new Server();
    const p = await page(server);
    p.view.changeViewSettings({captureMouse: false});
    server.down = true;
    await p.sync.syncNow();
    expect(server.asked).toEqual([`PUT /api/settings/${VIEW}`]);
  });

  it('takes a refused listing as no listing, and tries again', async () => {
    const server = new Server();
    server.status = 404;
    const p = await page(server);
    expect(await p.sync.syncNow()).toBe('failed');
    server.status = null;
    server.missions.add('valley');
    expect(await p.sync.syncNow()).toBe('done');
    expect(p.campaign.completedMissions().has('valley')).toBe(true);
  });

  it('never lets the pull undo a change made offline', async () => {
    const server = new Server();
    server.settings.set(
      VIEW,
      JSON.stringify({captureMouse: true, showFps: true}),
    );
    const p = await page(server);
    // Offline: the change stays here, marked.
    p.view.changeViewSettings({captureMouse: false});
    server.down = true;
    await p.sync.syncNow();
    server.down = false;
    await p.sync.syncNow();
    expect(p.view.viewSettings().captureMouse).toBe(false);
    expect(JSON.parse(server.settings.get(VIEW)!)).toMatchObject({
      captureMouse: false,
    });
  });

  it('shows the account’s newest settings in the live modules', async () => {
    const server = new Server();
    server.settings.set(VIEW, JSON.stringify({captureMouse: false}));
    server.settings.set(AUDIO, JSON.stringify({volume: 0.25, muted: true}));
    const p = await page(server);
    const heard = vi.fn();
    p.audio.onAudioSettings(heard);
    expect(await p.sync.syncNow()).toBe('done');
    expect(p.view.viewSettings().captureMouse).toBe(false);
    expect(p.audio.audioSettings()).toMatchObject({volume: 0.25, muted: true});
    expect(heard).toHaveBeenCalledWith(
      expect.objectContaining({volume: 0.25, muted: true}),
    );
    expect(view(p.local)).toEqual({captureMouse: false});
    // Taken from the server, so not owed back to it.
    expect(dirtyKeys(p)).toEqual([]);
  });

  it('makes the campaign the union of both sides', async () => {
    const server = new Server();
    server.missions = new Set(['lean', 'crow-raid']);
    const p = await page(server);
    p.campaign.markMissionComplete('valley');
    await p.sync.syncNow();
    expect([...p.campaign.completedMissions()].sort()).toEqual([
      'crow-raid',
      'lean',
      'valley',
    ]);
    expect([...server.missions].sort()).toEqual([
      'crow-raid',
      'lean',
      'valley',
    ]);
  });
});

describe('another account', () => {
  it('stops syncing and reloads on a 409', async () => {
    const server = new Server();
    const p = await page(server);
    p.view.changeViewSettings({captureMouse: false});
    server.status = 409;
    expect(await p.sync.syncNow()).toBe('stopped');
    expect(p.reload).toHaveBeenCalledOnce();
    // Nothing more is sent, whatever changes.
    const sent = server.asked.length;
    server.status = null;
    p.view.changeViewSettings({showFps: true});
    expect(await p.sync.syncNow()).toBe('stopped');
    expect(server.asked.length).toBe(sent);
    // And nothing was pulled into this store.
    expect(dirtyKeys(p)).toEqual([VIEW]);
  });

  it('stops on a 409 from a pull too', async () => {
    const server = new Server();
    const p = await page(server);
    server.status = 409;
    expect(await p.sync.syncNow()).toBe('stopped');
    expect(server.asked).toEqual(['GET /api/settings']);
    expect(p.reload).toHaveBeenCalledOnce();
  });
});

describe('signed out', () => {
  it('stops syncing on a 401 and leaves the reload to the page', async () => {
    vi.useFakeTimers();
    const server = new Server();
    const p = await page(server);
    const signedOut = vi.fn();
    p.sync.startSync({signedOut});
    await vi.advanceTimersByTimeAsync(0);
    server.status = 401;
    p.view.changeViewSettings({captureMouse: false});
    await vi.advanceTimersByTimeAsync(p.sync.SYNC_AFTER_MS);
    expect(signedOut).toHaveBeenCalledOnce();
    expect(p.reload).not.toHaveBeenCalled();
    // Nothing more is sent, and what changed stays owed to the account.
    const sent = server.asked.length;
    server.status = null;
    p.view.changeViewSettings({showFps: true});
    await vi.advanceTimersByTimeAsync(p.sync.RETRY_MAX_MS);
    expect(server.asked.length).toBe(sent);
    expect(signedOut).toHaveBeenCalledOnce();
    expect(dirtyKeys(p)).toEqual([VIEW]);
  });
});

describe('another tab of this browser', () => {
  /** Two tabs over one browser's storage, as `active`. */
  async function tabs(active: string | null = 'k1') {
    const server = new Server();
    const local = new MemoryStorage();
    const a = await page(server, local, active);
    const b = await page(server, local, active);
    return {server, local, a, b};
  }
  const prefix = (active: string | null) => (active ? `u:${active}:` : '');

  for (const active of ['k1', null]) {
    describe(active ? 'signed in' : 'a guest', () => {
      it('shows what another tab changed, and never writes back its old copy', async () => {
        const {local, a, b} = await tabs(active);
        b.view.changeViewSettings({captureMouse: false});
        a.storage(`${prefix(active)}${VIEW}`);
        expect(a.view.viewSettings().captureMouse).toBe(false);
        a.view.changeViewSettings({showFps: true});
        expect(view(local, prefix(active))).toMatchObject({
          captureMouse: false,
          showFps: true,
        });
      });

      it('tells the sound’s watchers', async () => {
        const {a, b} = await tabs(active);
        const heard = vi.fn();
        a.audio.onAudioSettings(heard);
        b.audio.changeAudioSettings({muted: true});
        a.storage(`${prefix(active)}${AUDIO}`);
        expect(a.audio.audioSettings().muted).toBe(true);
        expect(heard).toHaveBeenCalledWith(
          expect.objectContaining({muted: true}),
        );
      });

      it('shows a mission another tab won to a menu already open', async () => {
        const {createMemo, createRoot} = await import('solid-js');
        const {a, b} = await tabs(active);
        const won = createRoot(() =>
          createMemo(() => [...a.campaign.completedMissions()]),
        );
        expect(won()).toEqual([]);
        b.campaign.markMissionComplete('valley');
        a.storage(`${prefix(active)}sengoku-campaign`);
        expect(won()).toEqual(['valley']);
      });
    });
  }

  it('keeps a setting changed here when another tab’s pull lands over it', async () => {
    const {server, local, a, b} = await tabs();
    server.settings.set(VIEW, JSON.stringify({captureMouse: true}));
    // B changes the view. A pulls before B's change reaches it, and its
    // write of the account's older value lands over B's.
    b.view.changeViewSettings({captureMouse: false});
    local.setItem(`u:k1:${VIEW}`, JSON.stringify({captureMouse: true}));
    b.storage(`u:k1:${VIEW}`);
    expect(b.view.viewSettings().captureMouse).toBe(false);
    expect(await a.sync.syncNow()).toBe('done');
    expect(JSON.parse(server.settings.get(VIEW)!)).toMatchObject({
      captureMouse: false,
    });
    expect(view(local)).toMatchObject({captureMouse: false});
    expect(dirtyKeys(a)).toEqual([]);
  });

  it('shows a setting owed by another tab as soon as its mark arrives', async () => {
    const {local, a} = await tabs();
    // B's mark (the value it owes) reaches A before or after the setting.
    local.setItem(
      `u:k1:sync-dirty:${VIEW}`,
      JSON.stringify({captureMouse: false}),
    );
    a.storage(`u:k1:sync-dirty:${VIEW}`);
    expect(a.view.viewSettings().captureMouse).toBe(false);
    expect(view(local)).toMatchObject({captureMouse: false});
  });

  for (const active of ['k1', null]) {
    it(`puts back a mission another tab’s write dropped (${active ? 'signed in' : 'a guest'})`, async () => {
      const {local, a, b} = await tabs(active);
      const key = `${prefix(active)}sengoku-campaign`;
      // Both tabs read no progress; A writes its win, then B writes its
      // own over it, from what it read before A's write landed.
      a.campaign.markMissionComplete('valley');
      local.setItem(key, '["lean"]');
      a.storage(key);
      expect(JSON.parse(local.getItem(key)!)).toEqual(['lean', 'valley']);
      // B hears that write, and has nothing to put back.
      b.storage(key);
      expect(JSON.parse(local.getItem(key)!)).toEqual(['lean', 'valley']);
    });
  }

  it('leaves progress another tab removed altogether', async () => {
    const {local, a} = await tabs();
    a.campaign.markMissionComplete('valley');
    local.removeItem('u:k1:sengoku-campaign');
    a.storage('u:k1:sengoku-campaign');
    expect(local.getItem('u:k1:sengoku-campaign')).toBeNull();
  });

  it('forgets what it wrote once another tab removed the progress', async () => {
    const {local, a} = await tabs();
    const key = 'u:k1:sengoku-campaign';
    // Removed, then the whole store cleared (an event with no key).
    for (const [remove, heard] of [
      [() => local.removeItem(key), key],
      [() => local.items.clear(), null],
    ] as const) {
      a.campaign.markMissionComplete('valley');
      remove();
      a.storage(heard);
      // Another tab then wins a mission: valley does not come back.
      local.setItem(key, '["lean"]');
      a.storage(key);
      expect(JSON.parse(local.getItem(key)!)).toEqual(['lean']);
      local.removeItem(key);
      a.storage(key);
    }
  });

  it('shows the defaults where another tab removed a setting, or cleared the store', async () => {
    const {local, a, b} = await tabs();
    b.view.changeViewSettings({captureMouse: false});
    a.storage(`u:k1:${VIEW}`);
    expect(a.view.viewSettings().captureMouse).toBe(false);
    // Taken by the server, then removed: nothing is owed, so it is gone.
    expect(await b.sync.syncNow()).toBe('done');
    local.removeItem(`u:k1:${VIEW}`);
    a.storage(`u:k1:${VIEW}`);
    expect(a.view.viewSettings().captureMouse).toBe(true);
    // Changed again, then the whole store cleared, the mark with it.
    b.view.changeViewSettings({captureMouse: false});
    a.storage(`u:k1:${VIEW}`);
    expect(a.view.viewSettings().captureMouse).toBe(false);
    local.items.clear();
    a.storage(null);
    expect(a.view.viewSettings().captureMouse).toBe(true);
  });

  it('syncs one tab at a time, so pushes reach the server in order', async () => {
    const {server, a, b} = await tabs();
    // The browser's lock manager, shared by its tabs: one holder at a time.
    vi.stubGlobal('navigator', {locks: webLocks()});
    b.view.changeViewSettings({captureMouse: false});
    const both = [a.sync.syncNow(), b.sync.syncNow()];
    expect(await Promise.all(both)).toEqual(['done', 'done']);
    // A pushed the change and pulled; B, after it, owed nothing.
    expect(server.asked).toEqual([
      `PUT /api/settings/${VIEW}`,
      'GET /api/settings',
      'GET /api/campaign',
      'GET /api/files?since=0',
      'GET /api/settings',
      'GET /api/campaign',
      'GET /api/files?since=0',
    ]);
  });

  it('sends what a tab that closed before its sync left owed', async () => {
    vi.useFakeTimers();
    const {server, local, a, b} = await tabs();
    a.sync.startSync();
    await vi.advanceTimersByTimeAsync(0);
    server.asked = [];
    // B changes a setting and wins a mission, then closes before it syncs.
    b.view.changeViewSettings({captureMouse: false});
    b.campaign.markMissionComplete('valley');
    a.storage(`u:k1:sync-dirty:${VIEW}`);
    a.storage('u:k1:sync-won:valley');
    await vi.advanceTimersByTimeAsync(a.sync.SYNC_AFTER_MS);
    expect(JSON.parse(server.settings.get(VIEW)!)).toMatchObject({
      captureMouse: false,
    });
    expect(server.missions.has('valley')).toBe(true);
    // A mark taken away (another tab's sync) asks for nothing.
    server.asked = [];
    local.removeItem('u:k1:sync-won:valley');
    a.storage('u:k1:sync-won:valley');
    await vi.advanceTimersByTimeAsync(a.sync.SYNC_AFTER_MS);
    expect(server.asked).toEqual([]);
  });

  it('puts back a value still owed where another tab removed the setting', async () => {
    const {local, a, b} = await tabs();
    b.view.changeViewSettings({captureMouse: false});
    local.removeItem(`u:k1:${VIEW}`);
    a.storage(`u:k1:${VIEW}`);
    expect(a.view.viewSettings().captureMouse).toBe(false);
    expect(view(local)).toMatchObject({captureMouse: false});
  });

  it('passes a pull in one tab on to the others', async () => {
    const {server, a, b} = await tabs();
    server.settings.set(VIEW, JSON.stringify({captureMouse: false}));
    await a.sync.syncNow();
    b.storage(`u:k1:${VIEW}`);
    expect(b.view.viewSettings().captureMouse).toBe(false);
  });

  it('heeds no other key, no other account’s and no sessionStorage', async () => {
    const {local, a} = await tabs();
    local.setItem(`u:k1:${VIEW}`, JSON.stringify({captureMouse: false}));
    a.storage(VIEW);
    a.storage(`u:a1:${VIEW}`);
    a.storage('active-account');
    a.storage(`u:k1:${VIEW}`, new MemoryStorage());
    expect(a.view.viewSettings().captureMouse).toBe(true);
    a.storage(`u:k1:${VIEW}`);
    expect(a.view.viewSettings().captureMouse).toBe(false);
  });
});

describe('a guest', () => {
  it('keeps today’s keys, owes nothing and sends nothing', async () => {
    const server = new Server();
    const p = await page(server, new MemoryStorage(), null);
    p.view.changeViewSettings({captureMouse: false});
    p.audio.changeAudioSettings({muted: true});
    p.campaign.markMissionComplete('valley');
    expect([...p.local.items.keys()].sort()).toEqual([
      'sengoku-campaign',
      AUDIO,
      VIEW,
    ]);
    expect(await p.sync.syncNow()).toBe('stopped');
    p.sync.startSync();
    expect(server.asked).toEqual([]);
    expect(await p.guest.guestDataOffered()).toBeNull();
  });

  it('is not the account: an account’s page reads its own keys only', async () => {
    const local = new MemoryStorage();
    local.setItem(VIEW, JSON.stringify({captureMouse: false}));
    const p = await page(new Server(), local);
    expect(p.view.viewSettings().captureMouse).toBe(true);
  });
});

describe('when it syncs', () => {
  it('never once stopped before /api/me answers', async () => {
    const server = new Server();
    let answer!: () => void;
    server.meAnswers = new Promise(resolve => (answer = resolve));
    const p = await page(server);
    p.view.changeViewSettings({captureMouse: false});
    const stop = p.sync.startSync();
    stop();
    answer();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(server.asked).toEqual([]);
  });

  it('at start once /api/me confirms, after changes pause, and back online', async () => {
    vi.useFakeTimers();
    const server = new Server();
    const p = await page(server);
    p.sync.startSync();
    await vi.advanceTimersByTimeAsync(0);
    expect(server.asked).toEqual([
      'GET /api/settings',
      'GET /api/campaign',
      'GET /api/files?since=0',
    ]);

    server.asked = [];
    p.view.changeViewSettings({captureMouse: false});
    p.view.changeViewSettings({showFps: true});
    await vi.advanceTimersByTimeAsync(p.sync.SYNC_AFTER_MS - 1);
    expect(server.asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.asked).toEqual([
      `PUT /api/settings/${VIEW}`,
      'GET /api/settings',
      'GET /api/campaign',
      'GET /api/files?since=0',
    ]);

    server.asked = [];
    server.down = true;
    p.campaign.markMissionComplete('valley');
    await vi.advanceTimersByTimeAsync(p.sync.SYNC_AFTER_MS);
    expect(p.store.queuedMissions()).toEqual(['valley']);
    server.down = false;
    p.online();
    await vi.advanceTimersByTimeAsync(0);
    expect(p.store.queuedMissions()).toEqual([]);
    expect(server.missions.has('valley')).toBe(true);
  });

  it('never where the server names another account the page could not switch to', async () => {
    vi.useFakeTimers();
    const server = new Server();
    server.me = {signedIn: true, id: 'k2', name: 'Hana'};
    const local = new MemoryStorage();
    const p = await page(server, local);
    // Storage full: the switch to k2 cannot be noted, so the page stays k1.
    local.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    p.sync.startSync();
    await vi.advanceTimersByTimeAsync(p.sync.RETRY_MAX_MS);
    expect(server.asked).toEqual([]);
    expect(p.reload).not.toHaveBeenCalled();
  });

  it('tries a failed sync again, waiting longer after each failure in a row', async () => {
    vi.useFakeTimers();
    const server = new Server();
    const p = await page(server);
    server.status = 503;
    p.sync.startSync();
    await vi.advanceTimersByTimeAsync(0);
    const tries = (): number =>
      server.asked.filter(a => a === 'GET /api/settings').length;
    expect(tries()).toBe(1);

    // 5 s, then 10 s, then 20 s: each wait twice the last.
    await vi.advanceTimersByTimeAsync(p.sync.RETRY_FIRST_MS - 1);
    expect(tries()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(tries()).toBe(2);
    await vi.advanceTimersByTimeAsync(2 * p.sync.RETRY_FIRST_MS - 1);
    expect(tries()).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(tries()).toBe(3);

    // Never longer than the cap.
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    const hour = tries();
    await vi.advanceTimersByTimeAsync(p.sync.RETRY_MAX_MS);
    expect(tries()).toBe(hour + 1);

    // Once the server is back, a mission won offline goes up, and the
    // retries stop.
    p.campaign.markMissionComplete('valley');
    server.status = null;
    await vi.advanceTimersByTimeAsync(p.sync.RETRY_MAX_MS);
    expect(server.missions.has('valley')).toBe(true);
    const settled = server.asked.length;
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(server.asked.length).toBe(settled);
  });

  /** A page whose server answers each sync request 503, `delayMs` late. */
  async function slowFailing(delayMs: number) {
    vi.useFakeTimers();
    const server = new Server();
    server.status = 503;
    const p = await page(server);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url !== '/api/me') await new Promise(r => setTimeout(r, delayMs));
        return server.fetch(url, init);
      }),
    );
    const tries = (): number =>
      server.asked.filter(a => a === 'GET /api/settings').length;
    return {p, tries};
  }

  it('counts a sync joined while it ran as one failure, not two', async () => {
    const {p, tries} = await slowFailing(100);
    p.sync.startSync();
    await vi.advanceTimersByTimeAsync(10);
    // Back online while the first sync is still out: it joins that one.
    p.online();
    await vi.advanceTimersByTimeAsync(90);
    expect(tries()).toBe(1);
    // The retry 5 s on, which the server hears 100 ms later.
    await vi.advanceTimersByTimeAsync(p.sync.RETRY_FIRST_MS + 100);
    expect(tries()).toBe(2);
  });

  it('tries nothing more once stopped, even a sync that fails after', async () => {
    const {p, tries} = await slowFailing(100);
    const stop = p.sync.startSync();
    await vi.advanceTimersByTimeAsync(10);
    stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(tries()).toBe(1);
  });

  it('asks /api/me again when back online, where it could not at start', async () => {
    const server = new Server();
    const p = await page(server);
    const fetch = vi.fn(async (url: string, init?: RequestInit) =>
      url === '/api/me'
        ? Promise.reject(new TypeError('offline'))
        : server.fetch(url, init),
    );
    vi.stubGlobal('fetch', fetch);
    p.sync.startSync();
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledWith('/api/me', expect.anything()),
    );
    await new Promise(r => setTimeout(r, 0));
    expect(server.asked).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(server.fetch));
    p.online();
    await vi.waitFor(() =>
      expect(server.asked).toEqual([
        'GET /api/settings',
        'GET /api/campaign',
        'GET /api/files?since=0',
      ]),
    );
  });
});

describe('a guest’s data at the first sign-in', () => {
  async function withGuestData() {
    const local = new MemoryStorage();
    local.setItem(VIEW, JSON.stringify({captureMouse: false, showFps: true}));
    local.setItem('sengoku-campaign', JSON.stringify(['valley', 'lean']));
    const server = new Server();
    server.missions = new Set(['iron']);
    server.settings.set(VIEW, JSON.stringify({captureMouse: true}));
    return {server, p: await page(server, local)};
  }

  it('is offered once, and kept: copied into the account, then uploaded', async () => {
    const {server, p} = await withGuestData();
    expect(await p.guest.guestDataOffered()).toEqual({
      play: true,
      saves: false,
      replays: false,
    });
    expect(
      await p.guest.answerGuestData(true, {
        play: true,
        saves: false,
        replays: false,
      }),
    ).toBe(true);
    expect(await p.guest.guestDataOffered()).toBeNull();
    expect(p.view.viewSettings()).toMatchObject({
      captureMouse: false,
      showFps: true,
    });
    expect([...p.campaign.completedMissions()].sort()).toEqual([
      'lean',
      'valley',
    ]);
    await p.sync.syncNow();
    // The guest's settings are the newest write; progress is a union.
    expect(JSON.parse(server.settings.get(VIEW)!)).toEqual({
      captureMouse: false,
      showFps: true,
    });
    expect([...server.missions].sort()).toEqual(['iron', 'lean', 'valley']);
    expect([...p.campaign.completedMissions()].sort()).toEqual([
      'iron',
      'lean',
      'valley',
    ]);
    // The guest's own copy is left as it was.
    expect(view(p.local, '')).toEqual({captureMouse: false, showFps: true});
    const reloaded = await page(server, p.local);
    expect(await reloaded.guest.guestDataOffered()).toBeNull();
  });

  it('declined, leaves the guest’s data and the account apart', async () => {
    const {server, p} = await withGuestData();
    expect(
      await p.guest.answerGuestData(false, {
        play: true,
        saves: false,
        replays: false,
      }),
    ).toBe(true);
    expect(await p.guest.guestDataOffered()).toBeNull();
    await p.sync.syncNow();
    expect(JSON.parse(server.settings.get(VIEW)!)).toEqual({
      captureMouse: true,
    });
    expect([...server.missions]).toEqual(['iron']);
    expect(p.view.viewSettings().captureMouse).toBe(true);
    expect([...p.campaign.completedMissions()]).toEqual(['iron']);
    expect(p.local.getItem('sengoku-campaign')).toBe('["valley","lean"]');
  });

  it('is not offered where the guest has played nothing', async () => {
    const p = await page(new Server());
    expect(await p.guest.guestDataOffered()).toBeNull();
  });

  it('never offers another account’s data', async () => {
    const local = new MemoryStorage();
    local.setItem(`u:a1:${VIEW}`, JSON.stringify({captureMouse: false}));
    local.setItem('u:a1:sengoku-campaign', '["valley"]');
    const p = await page(new Server(), local);
    expect(await p.guest.guestDataOffered()).toBeNull();
  });
});
