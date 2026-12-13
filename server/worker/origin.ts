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
 * dials its own host. Both hosts reach the same objects.
 */
export function movedHome(url: URL): boolean {
  return (
    url.hostname.endsWith('.workers.dev') &&
    url.pathname !== '/health' &&
    url.pathname !== '/relay' &&
    !url.pathname.startsWith('/relay/')
  );
}

/** A local dev page: Vite or `cf dev`, any port. */
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d+$/;

/**
 * Whether a relay socket's handshake Origin is a page of the game: the
 * home host, the workers.dev host the request came in on (pages loaded there
 * before the move still dial it), or a local dev page. Anything else,
 * a missing Origin included, is another site that would be opening a socket
 * as the signed-in player.
 */
export function relayOriginAllowed(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin === null) return false;
  if (origin === HOME || LOCAL.test(origin)) return true;
  const own = new URL(request.url);
  return (
    own.hostname.endsWith('.workers.dev') && origin === `https://${own.host}`
  );
}
