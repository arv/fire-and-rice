import {describe, expect, it} from 'vitest';
import type {ConnAccount} from '../src/relay.ts';
import {
  SIGNED_OUT_MEMORY_MS,
  SignedOut,
  type SignedOutStorage,
} from './signedOut.ts';

/** A Durable Object's storage, as far as SignedOut uses it. */
function storage(): SignedOutStorage & {keys(): string[]} {
  const map = new Map<string, number>();
  return {
    async put(key, value) {
      map.set(key, value);
    },
    async get<T>(keys: string[]) {
      return new Map(
        keys.filter(k => map.has(k)).map(k => [k, map.get(k)!]),
      ) as unknown as Map<string, T>;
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

const account = (userId: string, session: string): ConnAccount => ({
  userId,
  session,
  name: userId,
});
const T = 1_000_000;

describe('a socket read before its sign-out and arriving after', () => {
  it('opens as a guest; other sessions and accounts do not', async () => {
    const out = new SignedOut(storage());
    await out.mark({userId: 'u1', session: 's1'}, T);
    expect(await out.vet(account('u1', 's1'), T + 1)).toBeUndefined();
    expect(await out.vet(account('u1', 's2'), T + 1)).toEqual(
      account('u1', 's2'),
    );
    expect(await out.vet(account('u2', 's3'), T + 1)).toBeDefined();
    expect(await out.vet(undefined, T + 1)).toBeUndefined();
  });

  it('opens as a guest for every session of an account closed whole', async () => {
    const out = new SignedOut(storage());
    await out.mark({userId: 'u1'}, T);
    expect(await out.vet(account('u1', 's1'), T + 1)).toBeUndefined();
    expect(await out.vet(account('u1', 's9'), T + 1)).toBeUndefined();
    expect(await out.vet(account('u2', 's1'), T + 1)).toBeDefined();
  });

  it('is still refused by an object evicted and started afresh', async () => {
    const kept = storage();
    await new SignedOut(kept).mark({userId: 'u1', session: 's1'}, T);
    const restarted = new SignedOut(kept);
    expect(await restarted.vet(account('u1', 's1'), T + 1)).toBeUndefined();
  });

  it('is forgotten once nothing in flight can carry it', async () => {
    const kept = storage();
    const out = new SignedOut(kept);
    await out.mark({userId: 'u1', session: 's1'}, T);
    expect(
      await out.vet(account('u1', 's1'), T + SIGNED_OUT_MEMORY_MS - 1),
    ).toBeUndefined();
    expect(
      await out.vet(account('u1', 's1'), T + SIGNED_OUT_MEMORY_MS),
    ).toBeDefined();
    // The next sign-out sweeps it from storage.
    await out.mark({userId: 'u2', session: 's2'}, T + SIGNED_OUT_MEMORY_MS);
    expect(kept.keys()).toEqual(['signed-out/s:s2']);
  });
});
