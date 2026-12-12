/**
 * Fire and Rice on Cloudflare: the Worker in front of everything.
 *
 * The game itself is static assets, served by Cloudflare before this code
 * runs (cloudflare.config.ts; dist/_headers adds the cross-origin isolation the
 * game needs). This Worker answers only what assets cannot:
 *
 *   /relay                  the lobby object's socket: room list, tables
 *   /relay/room/<id>        a match's socket, in its own room object
 *   /health                 the lobby's numbers
 *
 * Objects are reached only through here, so what the Worker tells them
 * about a client (socket.ts) is the only account of it they get.
 */
import {exports} from 'cloudflare:workers';
import {LobbyObject} from './lobbyObject.ts';
import {RoomObject} from './roomObject.ts';
import {CLIENT_HEADER, workerClient} from './socket.ts';

export {LobbyObject, RoomObject};

const ROOM_PATH = /^\/relay\/room\/([0-9a-f]{64})$/;

function lobby(): DurableObjectStub<LobbyObject> {
  return exports.LobbyObject.get(exports.LobbyObject.idFromName('lobby'));
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return Response.json({ok: true, lobby: await lobby().stats()});
    }
    if (url.pathname !== '/relay' && !url.pathname.startsWith('/relay/')) {
      // Not ours after all (run_worker_first matched loosely): the game.
      return env.ASSETS.fetch(request);
    }
    if (request.headers.get('upgrade') !== 'websocket') {
      return new Response('expected a websocket', {status: 426});
    }
    const headers = new Headers(request.headers);
    headers.set(CLIENT_HEADER, JSON.stringify(workerClient(request)));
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
    return exports.RoomObject.get(id).fetch(forwarded);
  },
} satisfies ExportedHandler<Env>;
