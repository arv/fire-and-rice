import {describe, expect, it} from 'vitest';
import {
  AccountRooms,
  ROOM_MEMORY_MS,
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
});
