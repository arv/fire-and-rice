/**
 * The sessions and accounts whose sockets an object closed lately, kept in
 * the object's storage. A socket's account is read by the Worker before it
 * reaches the object; one read before a sign-out and arriving after must
 * open as a guest, even when the object was evicted or reset in between
 * (the lobby sits idle while its matches are played), so this is not kept
 * in memory.
 *
 * Reads and writes rely on the object's input gate: no other event is
 * taken in while one of them is under way, so a check and the open that
 * follows it see every sign-out before them.
 */
import type {ConnAccount, SocketsOf} from '../src/relay.ts';

/** How long a closed session (or account) is remembered: longer than any
 * handshake takes to reach the object. */
export const SIGNED_OUT_MEMORY_MS = 10 * 60 * 1000;

/** The part of a Durable Object's storage this uses. */
export interface SignedOutStorage {
  put(key: string, value: number): Promise<void>;
  get<T>(keys: string[]): Promise<Map<string, T>>;
  list<T>(options: {prefix: string}): Promise<Map<string, T>>;
  delete(keys: string[]): Promise<number>;
}

const PREFIX = 'signed-out/';
const sessionKey = (session: string): string => `${PREFIX}s:${session}`;
const userKey = (userId: string): string => `${PREFIX}u:${userId}`;

export class SignedOut {
  readonly #storage: SignedOutStorage;

  constructor(storage: SignedOutStorage) {
    this.#storage = storage;
  }

  /** The session's sockets (or, with none named, the account's) are being
   * closed: a later one of them opens as a guest. */
  async mark(of: SocketsOf, now: number): Promise<void> {
    const key =
      of.session !== undefined ? sessionKey(of.session) : userKey(of.userId);
    await this.#storage.put(key, now + SIGNED_OUT_MEMORY_MS);
    const all = await this.#storage.list<number>({prefix: PREFIX});
    const stale = [...all].filter(([, until]) => until <= now).map(([k]) => k);
    if (stale.length > 0) await this.#storage.delete(stale);
  }

  /** The account a socket may open as: none, if it was signed out. */
  async vet(
    account: ConnAccount | undefined,
    now: number,
  ): Promise<ConnAccount | undefined> {
    if (!account) return undefined;
    const found = await this.#storage.get<number>([
      sessionKey(account.session),
      userKey(account.userId),
    ]);
    return [...found.values()].some(until => until > now) ? undefined : account;
  }
}
