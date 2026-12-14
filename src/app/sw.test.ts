import {afterEach, describe, expect, it, vi} from 'vitest';

const HOME = 'https://fireandrice.app';
const WORKERS = 'https://fire-and-rice.example.workers.dev';

type Handler = (event: {
  request?: Request;
  respondWith?(response: Promise<Response>): void;
  waitUntil?(work: Promise<unknown>): void;
}) => void;

/** A service worker served from `origin`, loaded as a browser would load
 * it: its handlers, and what it did to its caches and registration. */
async function serviceWorker(origin: string) {
  const handlers = new Map<string, Handler>();
  const deleted: string[] = [];
  const unregister = vi.fn(async () => true);
  const fetched = vi.fn(async () => new Response(''));
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('caches', {
    keys: async () => ['serf-shell-1', 'serf-assets-1', 'other'],
    delete: async (name: string) => {
      deleted.push(name);
      return true;
    },
  });
  vi.stubGlobal('self', {
    location: {origin, hostname: new URL(origin).hostname},
    registration: {unregister},
    clients: {claim: async () => undefined},
    addEventListener: (type: string, handler: Handler) =>
      handlers.set(type, handler),
  });
  vi.resetModules();
  // A worker script, not a module of the app: it has no types to import.
  await import(/* @vite-ignore */ new URL('./sw.js', import.meta.url).href);
  /** Run a lifecycle event to its end. */
  const run = async (type: string): Promise<void> => {
    const work: Promise<unknown>[] = [];
    handlers.get(type)!({waitUntil: p => work.push(p)});
    await Promise.allSettled(work);
  };
  /** Whether the worker answers a request itself; one it leaves alone
   * goes to the network as if there were no worker. */
  const answers = (path: string, mode: RequestMode): boolean => {
    const request = new Request(origin + path);
    Object.defineProperty(request, 'mode', {value: mode});
    let took = false;
    handlers.get('fetch')!({
      request,
      respondWith: response => {
        took = true;
        // What it answers with is not what this asks.
        response.catch(() => undefined);
      },
    });
    return took;
  };
  return {run, answers, deleted, unregister, fetched};
}

afterEach(() => vi.unstubAllGlobals());

describe('the service worker', () => {
  it('answers a launch of the game from its cache', async () => {
    expect((await serviceWorker(HOME)).answers('/?seed=7', 'navigate')).toBe(
      true,
    );
  });

  it('leaves signing in to the server: Google round trips are navigations', async () => {
    const sw = await serviceWorker(HOME);
    expect(sw.answers('/auth/google?return=/', 'navigate')).toBe(false);
    expect(sw.answers('/auth/google/callback?code=c&state=s', 'navigate')).toBe(
      false,
    );
  });

  it('leaves the account API to the server', async () => {
    const sw = await serviceWorker(HOME);
    expect(sw.answers('/api/me', 'cors')).toBe(false);
    expect(sw.answers('/api/names/Kenji', 'cors')).toBe(false);
  });
});

describe('the service worker on the old workers.dev host', () => {
  it('answers nothing, so page loads reach the server and its move home', async () => {
    const sw = await serviceWorker(WORKERS);
    expect(sw.answers('/', 'navigate')).toBe(false);
    expect(sw.answers('/index.js', 'cors')).toBe(false);
  });

  it('keeps nothing, and on taking over drops the old caches and unregisters', async () => {
    const sw = await serviceWorker(WORKERS);
    await sw.run('install');
    expect(sw.fetched).not.toHaveBeenCalled();
    await sw.run('activate');
    expect(sw.deleted.sort()).toEqual(['serf-assets-1', 'serf-shell-1']);
    expect(sw.unregister).toHaveBeenCalledTimes(1);
  });
});
