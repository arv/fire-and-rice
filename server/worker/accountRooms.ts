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

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a room is remembered after the account last opened a socket to
 * it. A match goes quiet long before this, and a room deleted meanwhile is
 * only asked to close sockets it no longer has. */
export const ROOM_MEMORY_MS = 7 * DAY_MS;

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

  /** The account opened a socket to the room `route` (its object's id).
   * The write is made before anything is awaited: the object's storage
   * shows it to the very next read, so a sign-out the object takes in
   * while this waits finds the room. */
  async enter(userId: string, route: string, now: number): Promise<void> {
    await this.#storage.put(prefix(userId) + route, now);
    await this.rooms(userId, now);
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
