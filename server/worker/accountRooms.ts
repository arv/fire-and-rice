/**
 * Which match rooms each account has opened a socket to, kept by the lobby
 * object so that signing out (and, later, deleting the account) reaches
 * every socket of it: the lobby's own, and those in rooms, which are
 * objects of their own that the lobby otherwise forgets once a match is
 * handed over.
 *
 * Kept in the lobby's storage, not its memory: the lobby is idle, and so
 * evicted, for as long as the matches it began are played.
 */

import {ACCOUNT_SOCKET_MAX_MS} from '../src/relay.ts';

/** How long a room is remembered after the account last opened a socket to
 * it: twice as long as a room keeps such a socket open (the relay closes it
 * then, and the page's new one is entered afresh), so no open socket is
 * ever forgotten. A room deleted meanwhile is only asked to close sockets
 * it no longer has. */
export const ROOM_MEMORY_MS = 2 * ACCOUNT_SOCKET_MAX_MS;

/** The most rooms an account is remembered in at once: the calls a
 * sign-out makes. A player sits in one; a socket to a room past this plays
 * as a guest. */
export const ROOMS_MAX = 32;

/** The part of a Durable Object's storage this uses. */
export interface RoomsStorage {
  put(key: string, value: number): Promise<void>;
  list<T>(options: {prefix: string}): Promise<Map<string, T>>;
  delete(keys: string[]): Promise<number>;
}

const prefix = (userId: string): string => `rooms/${userId}/`;

export class AccountRooms {
  readonly #storage: RoomsStorage;

  constructor(storage: RoomsStorage) {
    this.#storage = storage;
  }

  /** The account is opening a socket to the room `route` (its object's
   * id). Answers whether it is remembered there; past ROOMS_MAX it is not,
   * and the socket must go on as a guest's. The write is made before
   * anything else here is awaited, and the object's input gate takes in no
   * other event while a storage call is under way (the lobby's check of
   * the session before this is one), so a sign-out finds the room. Await
   * nothing but storage before it. */
  async enter(userId: string, route: string, now: number): Promise<boolean> {
    const key = prefix(userId) + route;
    await this.#storage.put(key, now);
    if ((await this.rooms(userId, now)).length <= ROOMS_MAX) return true;
    await this.#storage.delete([key]);
    return false;
  }

  /** The rooms the account has had a socket in lately. Those it has not
   * been to for ROOM_MEMORY_MS are forgotten here. */
  async rooms(userId: string, now: number): Promise<string[]> {
    const p = prefix(userId);
    const seen = await this.#storage.list<number>({prefix: p});
    const live: string[] = [];
    const stale: string[] = [];
    for (const [key, at] of seen) {
      if (now - at < ROOM_MEMORY_MS) live.push(key.slice(p.length));
      else stale.push(key);
    }
    if (stale.length > 0) await this.#storage.delete(stale);
    return live;
  }
}
