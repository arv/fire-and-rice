/**
 * Where tables gather: the one lobby object. It lists the open rooms,
 * seats people by code, carries the host's settings and the table's chat,
 * and at the word go hands the table to a room object of its own, created
 * in the region nearest the players. The relay is the Node server's; only
 * what 'start' does differs.
 *
 * It keeps nothing in storage. A gathering table is a few people looking
 * at a settings screen, and a deploy that resets the lobby sends them back
 * to the start screen, as a Node restart always has; the matches already
 * playing are in their own objects and carry on.
 */
import {DurableObject, exports} from 'cloudflare:workers';
import {Relay, type Begun, type Conn} from '../src/relay.ts';
import {RoomTable, type Room} from '../src/rooms.ts';
import {pickRegion, type Place} from './region.ts';
import type {RoomInit} from './roomObject.ts';
import {acceptRelaySocket, placeOf, type WorkerClient} from './socket.ts';

export class LobbyObject extends DurableObject<Env> {
  readonly #table = new RoomTable();
  readonly #relay = new Relay(this.#table, {
    lobby: true,
    begin: (room, conns) => this.#handOver(room, conns),
  });

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade') !== 'websocket') {
      return new Response('expected a websocket', {status: 426});
    }
    return acceptRelaySocket(request, this.#relay);
  }

  /** For /health. */
  stats(): ReturnType<RoomTable['serverStats']> {
    return this.#table.serverStats();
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
      tokens: room.seats.map(s => s.token),
      ...(region !== undefined ? {region} : {}),
    };
    const {seats} = await stub.init(init);
    return {route: id.toString(), seats};
  }
}
