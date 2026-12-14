import {afterEach, describe, expect, it, vi} from 'vitest';

const ORIGIN = 'https://fireandrice.app';

type FetchHandler = (event: {
  request: Request;
  respondWith(response: Promise<Response>): void;
}) => void;

/** The service worker's fetch handler, loaded as a browser would load it. */
async function swFetch(): Promise<FetchHandler> {
  const handlers = new Map<string, FetchHandler>();
  vi.stubGlobal('self', {
    location: {origin: ORIGIN},
    addEventListener: (type: string, handler: FetchHandler) =>
      handlers.set(type, handler),
  });
  vi.resetModules();
  // A worker script, not a module of the app: it has no types to import.
  await import(/* @vite-ignore */ new URL('./sw.js', import.meta.url).href);
  return handlers.get('fetch')!;
}

afterEach(() => vi.unstubAllGlobals());

/** Whether the worker answers a request itself; one it leaves alone goes
 * to the network as if there were no worker. */
async function answered(path: string, mode: RequestMode): Promise<boolean> {
  const handle = await swFetch();
  const request = new Request(ORIGIN + path);
  Object.defineProperty(request, 'mode', {value: mode});
  let took = false;
  handle({
    request,
    respondWith: response => {
      took = true;
      // No caches here: what it answers with is not what this asks.
      response.catch(() => undefined);
    },
  });
  return took;
}

describe('the service worker', () => {
  it('answers a launch of the game from its cache', async () => {
    expect(await answered('/?seed=7', 'navigate')).toBe(true);
  });

  it('leaves signing in to the server: Google round trips are navigations', async () => {
    expect(await answered('/auth/google?return=/', 'navigate')).toBe(false);
    expect(
      await answered('/auth/google/callback?code=c&state=s', 'navigate'),
    ).toBe(false);
  });

  it('leaves the account API to the server', async () => {
    expect(await answered('/api/me', 'cors')).toBe(false);
    expect(await answered('/api/names/Kenji', 'cors')).toBe(false);
  });
});
