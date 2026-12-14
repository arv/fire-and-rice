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
async function serviceWorker(
  origin: string,
  /** What the shell cache holds as the document. */
  document?: () => Response,
) {
  const handlers = new Map<string, Handler>();
  const deleted: string[] = [];
  const unregister = vi.fn(async () => true);
  const fetched = vi.fn(async () => new Response(''));
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('caches', {
    keys: async () => ['serf-shell-1', 'serf-assets-1', 'other'],
    open: async () => ({match: async () => document?.()}),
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
  /** What the worker answers a request with, or null for one it leaves
   * alone, which goes to the network as if there were no worker. */
  const answer = (
    path: string,
    mode: RequestMode,
  ): Promise<Response> | null => {
    const request = new Request(origin + path);
    Object.defineProperty(request, 'mode', {value: mode});
    let answered: Promise<Response> | null = null;
    handlers.get('fetch')!({
      request,
      respondWith: response => {
        answered = response;
        // Not every caller reads the answer.
        response.catch(() => undefined);
      },
    });
    return answered;
  };
  const answers = (path: string, mode: RequestMode): boolean =>
    answer(path, mode) !== null;
  return {run, answer, answers, deleted, unregister, fetched};
}

afterEach(() => vi.unstubAllGlobals());

describe('the service worker', () => {
  it('answers a launch of the game from its cache', async () => {
    expect((await serviceWorker(HOME)).answers('/?seed=7', 'navigate')).toBe(
      true,
    );
  });

  it('answers a page load with the document it keeps', async () => {
    const sw = await serviceWorker(HOME, () => new Response('<!doctype html>'));
    const served = await sw.answer('/?seed=7', 'navigate')!;
    expect(await served.text()).toBe('<!doctype html>');
    expect(sw.fetched).not.toHaveBeenCalled();
  });

  it('answers a page of the guide offline, as every page is the one document', async () => {
    const sw = await serviceWorker(HOME, () => new Response('<!doctype html>'));
    const served = await sw.answer('/docs/buildings/smithy', 'navigate')!;
    expect(await served.text()).toBe('<!doctype html>');
    expect(sw.fetched).not.toHaveBeenCalled();
  });

  it('answers a page load with a document the browser accepts, though the host redirected it', async () => {
    // Cloudflare answers the precache's /index.html with a redirect to /,
    // and a redirected response to a navigation fails it: ERR_FAILED.
    const document = (): Response => {
      const kept = new Response('<!doctype html>', {
        headers: {'cross-origin-embedder-policy': 'require-corp'},
      });
      Object.defineProperty(kept, 'redirected', {value: true});
      return kept;
    };
    const sw = await serviceWorker(HOME, document);
    const served = await sw.answer('/', 'navigate')!;
    expect(served.redirected).toBe(false);
    expect(served.status).toBe(200);
    expect(served.headers.get('cross-origin-embedder-policy')).toBe(
      'require-corp',
    );
    expect(await served.text()).toBe('<!doctype html>');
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
