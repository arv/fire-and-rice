/** Which server this page's relay socket goes to. The page's own: the server
 * itself never loads this. */
import {RELAY_PATH, relayEndpoint} from './lobby';

/** Loopback in the spellings a URL can produce. */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Is this a server a link may point us at?
 *
 * Only our own host, or loopback while developing from loopback (vite and
 * the server run side by side on different ports there). Everything the
 * lobby shows is written by the server, and this page holds the saves and
 * the seat token. A URL parameter does not get to choose whose server that
 * is.
 */
function allowedRelay(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return false;
  if (url.hostname === location.hostname) return true;
  return LOOPBACK.has(url.hostname) && LOOPBACK.has(location.hostname);
}

export function relayUrl(search: string): string {
  const params = new URLSearchParams(search);
  const fromParam = params.get('relay');
  if (fromParam && allowedRelay(fromParam)) return relayEndpoint(fromParam);
  if (fromParam)
    console.warn(
      '[lobby] ignoring ?relay= pointing off this origin:',
      fromParam,
    );
  const fromEnv = import.meta.env.VITE_RELAY_URL as string | undefined;
  if (fromEnv) return relayEndpoint(fromEnv);
  // Production is served by the game's own server: same origin, same port,
  // upgraded in place. Dev runs vite and the server side by side. The path
  // is what the Worker routes on (the Node server answers on any path); it
  // keeps the relay apart from the game's own pages.
  if (import.meta.env.PROD) {
    return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${RELAY_PATH}`;
  }
  return `ws://${location.hostname}:8787${RELAY_PATH}`;
}
