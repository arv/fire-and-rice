import {describe, expect, it} from 'vitest';
import {ACCOUNT_SOCKET_MAX_MS} from '../src/relay.ts';
import {
  AccountRooms,
  ROOM_MEMORY_MS,
  ROOMS_MAX,
  type RoomsStorage,
} from './accountRooms.ts';

/** A Durable Object's storage, as far as AccountRooms uses it. */
function storage(): RoomsStorage & {keys(): string[]} {
  const map = new Map<string, number>();
  return {
    async put(key, value) {
      map.set(key, value);
    },
    async list<T>({prefix}: {prefix: string}) {
      return new Map(
        [...map].filter(([k]) => k.startsWith(prefix)),
      ) as unknown as Map<string, T>;
    },
    async delete(keys) {
      let n = 0;
      for (const k of keys) if (map.delete(k)) n++;
      return n;
    },
    keys: () => [...map.keys()].sort(),
  };
}

const T0 = Date.UTC(2026, 11, 13);

describe('the rooms an account plays in', () => {
  it('are each account’s own', async () => {
    const rooms = new AccountRooms(storage());
    await rooms.enter('u1', 'r1', T0);
    await rooms.enter('u1', 'r2', T0);
    await rooms.enter('u1', 'r1', T0 + 1);
    await rooms.enter('u2', 'r3', T0);
    expect((await rooms.rooms('u1', T0 + 2)).sort()).toEqual(['r1', 'r2']);
    expect(await rooms.rooms('u2', T0 + 2)).toEqual(['r3']);
    expect(await rooms.rooms('u3', T0 + 2)).toEqual([]);
  });

  it('are listed from the moment one is entered, before the write settles', async () => {
    // A Durable Object's storage applies a put when it is called and reads
    // its own pending writes: so does this one, with the write's promise
    // held open. The lobby's sign-out sweep, coming in while enter waits,
    // must find the room.
    const kept = storage();
    let settle: () => void = () => {};
    const slow: RoomsStorage = {
      ...kept,
      put: async (key, value) => {
        await kept.put(key, value);
        await new Promise<void>(go => (settle = go));
      },
    };
    const rooms = new AccountRooms(slow);
    const entering = rooms.enter('u1', 'r1', T0);
    expect(await rooms.rooms('u1', T0)).toEqual(['r1']);
    settle();
    await entering;
  });

  it('are forgotten a while after the last socket to them', async () => {
    const kept = storage();
    const rooms = new AccountRooms(kept);
    await rooms.enter('u1', 'old', T0);
    await rooms.enter('u1', 'back', T0);
    await rooms.enter('u1', 'back', T0 + ROOM_MEMORY_MS - 1);
    expect(await rooms.rooms('u1', T0 + ROOM_MEMORY_MS - 1)).toEqual([
      'old',
      'back',
    ]);
    expect(await rooms.rooms('u1', T0 + ROOM_MEMORY_MS)).toEqual(['back']);
    expect(kept.keys()).toEqual(['rooms/u1/back']);
    // Entering a room sweeps the account's old ones too.
    await rooms.enter('u1', 'new', T0 + 2 * ROOM_MEMORY_MS);
    expect(kept.keys()).toEqual(['rooms/u1/new']);
  });

  it('outlast every socket a room keeps open, with an hour to spare', async () => {
    const rooms = new AccountRooms(storage());
    await rooms.enter('u1', 'r1', T0);
    // The room closes the socket ACCOUNT_SOCKET_MAX_MS after it opened, on
    // its next check a minute or so later; till then a sign-out must find it.
    const closedBy = T0 + ACCOUNT_SOCKET_MAX_MS + 60 * 60_000;
    expect(await rooms.rooms('u1', closedBy)).toEqual(['r1']);
  });

  it(`are at most ${ROOMS_MAX}: one more plays as a guest`, async () => {
    const kept = storage();
    const rooms = new AccountRooms(kept);
    for (let i = 0; i < ROOMS_MAX; i++)
      expect(await rooms.enter('u1', `r${i}`, T0)).toBe(true);
    expect(await rooms.enter('u1', 'one-more', T0)).toBe(false);
    expect(await rooms.rooms('u1', T0)).toHaveLength(ROOMS_MAX);
    expect(kept.keys()).not.toContain('rooms/u1/one-more');
    // A room it is in already is entered again; another account is not
    // counted against it.
    expect(await rooms.enter('u1', 'r0', T0 + 1)).toBe(true);
    expect(await rooms.enter('u2', 'r0', T0)).toBe(true);
    // Once old ones are forgotten, there is room again.
    expect(await rooms.enter('u1', 'later', T0 + ROOM_MEMORY_MS)).toBe(true);
  });
});
