/**
 * Fire and Rice on Cloudflare: the Worker in front of everything.
 *
 * Every request comes here first (cloudflare.config.ts), so that workers.dev
 * can send page loads on to fireandrice.app. The game itself is static
 * assets, handed on to ASSETS (dist/_headers adds the cross-origin isolation
 * the game needs). This Worker answers only what assets cannot:
 *
 *   /relay                  the lobby object's socket: room list, tables
 *   /relay/room/<id>        a match's socket, in its own room object
 *   /health                 the lobby's numbers
 *   /auth/*, /api/*         accounts (accountRoutes.ts)
 *
 * Objects are reached only through here, so what the Worker tells them
 * about a client (socket.ts) is the only account of it they get.
 */
import {exports} from 'cloudflare:workers';
import {accountRoute, relayAccount} from './accountRoutes.ts';
import {LobbyObject} from './lobbyObject.ts';
import {HOME, movedHome, relayOriginAllowed} from './origin.ts';
import {RoomObject} from './roomObject.ts';
import {
  ACCOUNT_HEADER,
  CLIENT_HEADER,
  accountHeader,
  workerClient,
} from './socket.ts';

export {LobbyObject, RoomObject};

const ROOM_PATH = /^\/relay\/room\/([0-9a-f]{64})$/;

function lobby(): DurableObjectStub<LobbyObject> {
  return exports.LobbyObject.get(exports.LobbyObject.idFromName('lobby'));
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (movedHome(url)) {
      return Response.redirect(HOME + url.pathname + url.search, 301);
    }
    if (url.pathname === '/health') {
      return Response.json({ok: true, lobby: await lobby().stats()});
    }
    if (url.pathname !== '/relay' && !url.pathname.startsWith('/relay/')) {
      return (
        (await accountRoute(request, env, {
          closeSockets: of => lobby().closeSockets(of),
        })) ?? env.ASSETS.fetch(request)
      );
    }
    if (request.headers.get('upgrade') !== 'websocket') {
      return new Response('expected a websocket', {status: 426});
    }
    // A socket handshake carries the session cookie whatever page opened
    // it: only the game's own pages may, before the cookie is looked at.
    if (!relayOriginAllowed(request)) {
      return new Response('not from a page of the game', {status: 403});
    }
    const headers = new Headers(request.headers);
    headers.set(CLIENT_HEADER, JSON.stringify(workerClient(request)));
    // The account behind the socket, read once now: the lobby seats it by
    // name, and signing out finds it by its session. As with the client,
    // the Worker's word and never the caller's. A guest has no cookie, so
    // costs no read.
    const account = await relayAccount(request, env);
    if (account) headers.set(ACCOUNT_HEADER, accountHeader(account));
    else headers.delete(ACCOUNT_HEADER);
    const forwarded = new Request(request, {headers});
    if (url.pathname === '/relay') return lobby().fetch(forwarded);
    const match = ROOM_PATH.exec(url.pathname);
    if (!match) return new Response('no such room', {status: 404});
    let id: DurableObjectId;
    try {
      id = exports.RoomObject.idFromString(match[1]!);
    } catch {
      // Not an id this namespace ever made.
      return new Response('no such room', {status: 404});
    }
    // The lobby keeps where an account plays, for signing out to reach;
    // the socket does not wait for it.
    if (account) ctx.waitUntil(lobby().enter(account.userId, id.toString()));
    return exports.RoomObject.get(id).fetch(forwarded);
  },
} satisfies ExportedHandler<Env>;
