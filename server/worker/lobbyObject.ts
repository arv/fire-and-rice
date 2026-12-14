/**
 * Where tables gather: the one lobby object. It lists the open rooms,
 * seats people by code, carries the host's settings and the table's chat,
 * and at the word go hands the table to a room object of its own, created
 * in the region nearest the players. The relay is the Node server's; only
 * what 'start' does differs.
 *
 * It keeps no table in storage. A gathering table is a few people looking
 * at a settings screen, and a deploy that resets the lobby sends them back
 * to the start screen, as a Node restart always has; the matches already
 * playing are in their own objects and carry on. What it does keep is
 * which rooms each account has sockets in (accountRooms.ts), so that
 * signing out closes them all.
 */
import {DurableObject, exports} from 'cloudflare:workers';
import {
  Relay,
  type Begun,
  type Conn,
  type ConnAccount,
  type SocketsOf,
} from '../src/relay.ts';
import {RoomTable, type Room} from '../src/rooms.ts';
import {AccountRooms} from './accountRooms.ts';
import {pickRegion, type Place} from './region.ts';
import type {RoomInit} from './roomObject.ts';
import {SignedOut} from './signedOut.ts';
import {
  acceptRelaySocket,
  accountFromHeader,
  placeOf,
  type WorkerClient,
} from './socket.ts';

export class LobbyObject extends DurableObject<Env> {
  readonly #table = new RoomTable();
  readonly #relay = new Relay(this.#table, {
    lobby: true,
    begin: (room, conns) => this.#handOver(room, conns),
  });
  readonly #rooms = new AccountRooms(this.ctx.storage);
  readonly #signedOut = new SignedOut(this.ctx.storage);

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade') !== 'websocket') {
      return new Response('expected a websocket', {status: 426});
    }
    // The lobby has no clock of its own: each new socket is its moment to
    // close the signed-in ones kept too long (a room does it on its tick).
    this.#relay.retireSockets();
    return acceptRelaySocket(
      request,
      this.#relay,
      await this.#signedOut.vet(accountFromHeader(request), Date.now()),
    );
  }

  /** For /health. */
  stats(): ReturnType<RoomTable['serverStats']> {
    return this.#table.serverStats();
  }

  /** An account is opening a socket to a match room (the Worker asks,
   * before handing the socket on). Recorded first, so that a sign-out from
   * now on reaches the room; refused for a session signed out already, and
   * for an account in too many rooms, whose socket then opens as a
   * guest. */
  async enter(account: ConnAccount, route: string): Promise<boolean> {
    const now = Date.now();
    if (!(await this.#signedOut.vet(account, now))) return false;
    return this.#rooms.enter(account.userId, route, now);
  }

  /** Close the sockets of an account, or of one session of it: here, and
   * in every room it has been in lately. */
  async closeSockets(of: SocketsOf): Promise<void> {
    const now = Date.now();
    await this.#signedOut.mark(of, now);
    this.#relay.closeSockets(of);
    const routes = await this.#rooms.rooms(of.userId, now);
    await Promise.all(
      routes.map(route =>
        exports.RoomObject.get(
          exports.RoomObject.idFromString(route),
        ).closeSockets(of),
      ),
    );
  }

  /** Create the match's own object near the table, and give it the table. */
  async #handOver(room: Room, conns: readonly Conn[]): Promise<Begun> {
    const places = conns
      .map(c => placeOf(c.client as WorkerClient))
      .filter((p): p is Place => p !== undefined);
    const region = pickRegion(places);
    const id = exports.RoomObject.newUniqueId();
    const stub = exports.RoomObject.get(
      id,
      region !== undefined ? {locationHint: region} : undefined,
    );
    const init: RoomInit = {
      code: room.code,
      visibility: room.visibility,
      createdMs: room.createdMs,
      config: room.config,
      seats: room.seats.map(({userId, token}) =>
        userId !== undefined ? {userId, token} : {token},
      ),
      ...(region !== undefined ? {region} : {}),
    };
    const {seats} = await stub.init(init);
    return {route: id.toString(), seats};
  }
}
