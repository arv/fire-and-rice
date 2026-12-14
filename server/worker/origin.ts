/**
 * Which pages may act on a player's behalf. The session cookie is
 * SameSite=Lax, which keeps it off a cross-site POST but not off a
 * WebSocket handshake, so both checks here run before any cookie is read.
 */

/** The game's own host. */
export const HOME = 'https://fireandrice.app';

/** A state-changing request (POST, PUT, DELETE) came from a page of this
 * very site. A browser always sends Origin on one, so a missing Origin is
 * refused too. */
export function sameOrigin(request: Request): boolean {
  return request.headers.get('origin') === new URL(request.url).origin;
}

/**
 * Whether a request on workers.dev is sent on to HOME, the one host the
 * session cookie belongs to and Google sends players back to. Page loads
 * and the game's files are; the relay and /health are not, because a
 * socket cannot follow a redirect and a page loaded before the move still
 * dials its own host. Both hosts reach the same objects. Nor is the
 * service worker: a browser refuses one that redirects, so a worker
 * installed there could never update, and would serve its old game from
 * its cache forever; the new one steps aside (src/app/sw.js).
 */
export function movedHome(url: URL): boolean {
  return (
    url.hostname.endsWith('.workers.dev') &&
    url.pathname !== '/sw.js' &&
    url.pathname !== '/health' &&
    url.pathname !== '/relay' &&
    !url.pathname.startsWith('/relay/')
  );
}

/** A local dev page or server: Vite or `cf dev`, any port. */
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/;

/**
 * Who a relay socket's handshake Origin may speak as. The game's own pages
 * (the home host, or the workers.dev host the request came in on, which
 * pages loaded there before the move still dial) speak as the signed-in
 * player. A local dev page speaks as the player only to a local server:
 * to any other it is a guest, or every page anyone serves on localhost
 * could act as the player. Anything else, a missing Origin included, is
 * another site, and refused.
 */
export function relayOrigin(request: Request): 'player' | 'guest' | null {
  const origin = request.headers.get('origin');
  if (origin === null) return null;
  const own = new URL(request.url);
  if (
    origin === HOME ||
    (own.hostname.endsWith('.workers.dev') && origin === `https://${own.host}`)
  )
    return 'player';
  if (LOCAL.test(origin)) return LOCAL.test(own.origin) ? 'player' : 'guest';
  return null;
}
