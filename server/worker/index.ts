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
 *   /api/all-replays[/*]    the anonymous replay shelf (replayShelf.ts)
 *   /auth/*, /api/*         accounts (accountRoutes.ts)
 *
 * and, on the hour's cron trigger, the cleanup passes of the file routes
 * (fileCleanup.ts) and of the replay shelf (replayShelf.ts).
 *
 * Objects are reached only through here, so what the Worker tells them
 * about a client (socket.ts) is the only account of it they get.
 */
import {exports} from 'cloudflare:workers';
import {accountRoute, relayAccount} from './accountRoutes.ts';
import {cleanFiles} from './fileCleanup.ts';
import {LobbyObject} from './lobbyObject.ts';
import {HOME, movedHome, relayOrigin} from './origin.ts';
import {cleanShelf, replayShelfRoute} from './replayShelf.ts';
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
  scheduled(controller, env, ctx): void {
    ctx.waitUntil(cleanFiles(env, controller.scheduledTime));
    ctx.waitUntil(cleanShelf(env, controller.scheduledTime));
  },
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
        (await replayShelfRoute(request, env, ctx)) ??
        (await accountRoute(request, env, {
          closeSockets: of => lobby().closeSockets(of),
        })) ??
        env.ASSETS.fetch(request)
      );
    }
    if (request.headers.get('upgrade') !== 'websocket') {
      return new Response('expected a websocket', {status: 426});
    }
    // A socket handshake carries the session cookie whatever page opened
    // it: only the game's own pages may, before the cookie is looked at.
    const from = relayOrigin(request);
    if (!from) {
      return new Response('not from a page of the game', {status: 403});
    }
    const headers = new Headers(request.headers);
    headers.set(CLIENT_HEADER, JSON.stringify(workerClient(request)));
    // The account behind the socket, read once now: the lobby seats it by
    // name, and signing out finds it by its session. As with the client,
    // the Worker's word and never the caller's. A guest has no cookie, so
    // costs no read, and nor does a page that may not speak as the player.
    let account =
      from === 'player' ? await relayAccount(request, env) : undefined;
    const forward = (to: {fetch(r: Request): Promise<Response>}) => {
      if (account) headers.set(ACCOUNT_HEADER, accountHeader(account));
      else headers.delete(ACCOUNT_HEADER);
      return to.fetch(new Request(request, {headers}));
    };
    if (url.pathname === '/relay') return forward(lobby());
    const match = ROOM_PATH.exec(url.pathname);
    if (!match) return new Response('no such room', {status: 404});
    let id: DurableObjectId;
    try {
      id = exports.RoomObject.idFromString(match[1]!);
    } catch {
      // Not an id this namespace ever made.
      return new Response('no such room', {status: 404});
    }
    // The lobby keeps where an account plays, so that signing out reaches
    // the room: recorded before the socket goes on, or a sign-out between
    // the two would miss it. A session signed out meanwhile plays as a
    // guest. So does one whose room the lobby could not record (the lobby
    // reset by a deploy, say): a sign-out would not reach it, and the
    // socket itself must not fail for it, as a guest's never does.
    if (account) {
      try {
        if (!(await lobby().enter(account, id.toString()))) account = undefined;
      } catch (err) {
        console.log(`[auth] room not recorded for the account: ${String(err)}`);
        account = undefined;
      }
    }
    return forward(exports.RoomObject.get(id));
  },
} satisfies ExportedHandler<Env>;
