import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Me} from '../protocol/account.ts';
import {defaultLobbyConfig, type ServerLobbyMsg} from '../protocol/lobby.ts';
import type {LobbyHooks} from './lobbyClient.ts';

/** The one socket the lobby opens, and a way to speak as the server. */
class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket | undefined;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: {data: string}) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  readonly sent: unknown[] = [];
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeSocket.last = this;
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(): void {}
  say(msg: ServerLobbyMsg): void {
    this.onmessage?.({data: JSON.stringify(msg)});
  }
}

afterEach(() => vi.unstubAllGlobals());

const GUEST: Me = {signedIn: false, canSignIn: true};
const KENJI: Me = {signedIn: true, id: 'k1', name: 'Kenji'};
const HIRO: Me = {signedIn: true, id: 'h1', name: 'Hiro'};

/** A browser's storage, as far as the stash uses it. */
class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

/** A fresh page signed in as `me`: signing in or out reloads, so each
 * account gets modules of its own, which read who it is as they load. */
async function page(me: Me): Promise<typeof import('./lobbyClient.ts')> {
  try {
    if (me.signedIn) localStorage.setItem('active-account', me.id);
    else localStorage.removeItem('active-account');
  } catch {
    // No storage on this page: it runs as a guest.
  }
  vi.resetModules();
  return import('./lobbyClient.ts');
}

/** The keys a seat is stashed under. */
const seatKeys = (store: MemoryStorage): string[] =>
  [...store.items.keys()].filter(k => k.endsWith('sengoku-seat'));

/** Open the lobby as `me`, hosting or knocking at `mp`; answers once its
 * socket is open. */
async function lobby(
  mp = 'new',
  me: Me = GUEST,
): Promise<{hooks: () => LobbyHooks; server: FakeSocket}> {
  const {runLobby} = await page(me);
  vi.stubGlobal('WebSocket', FakeSocket);
  FakeSocket.last = undefined;
  let hooks: LobbyHooks | undefined;
  void runLobby(
    'ws://relay',
    {mp, open: false, init: defaultLobbyConfig()},
    {present: h => (hooks = h), signal: new AbortController().signal},
  );
  await vi.waitFor(() => expect(FakeSocket.last).toBeDefined());
  return {hooks: () => hooks!, server: FakeSocket.last!};
}

function room(yourSeat: number, names: (string | undefined)[]): ServerLobbyMsg {
  return {
    t: 'room',
    code: 'ABCDE',
    yourSeat,
    seats: names.map(name => ({
      kind: 'human',
      connected: true,
      ...(name !== undefined ? {name} : {}),
    })),
    config: defaultLobbyConfig(),
    open: false,
  };
}

describe('the table’s chat', () => {
  it('keeps each line under who said it, when the seats are numbered again', async () => {
    const {hooks, server} = await lobby();
    // Kenji hosts, a guest sits second, this player third.
    server.say(room(2, ['Kenji', undefined, 'Hiro']));
    server.say({t: 'chat', playerId: 0, text: 'welcome'});
    server.say({t: 'chat', playerId: 1, text: 'hi'});
    server.say({t: 'chat', playerId: 2, text: 'hello'});
    // Kenji leaves: the guest is seat 0 now, this player seat 1.
    server.say(room(1, [undefined, 'Hiro']));
    server.say({t: 'chat', playerId: 0, text: 'where did he go?'});
    expect(
      hooks()
        .view()
        .chat.map(l => [l.mine ? 'You' : (l.name ?? 'Guest'), l.text]),
    ).toEqual([
      ['Kenji', 'welcome'],
      ['Guest', 'hi'],
      ['You', 'hello'],
      ['Guest', 'where did he go?'],
    ]);
  });
});

/** A room object's id. */
const ROUTE = 'a'.repeat(64);

describe('the stashed seat', () => {
  /** Seat this browser in a match begun as `me`. */
  async function seated(me: Me): Promise<void> {
    const {server} = await lobby('new', me);
    server.say(room(0, [me.signedIn ? me.name : undefined]));
    server.say({
      t: 'begin',
      playerId: 0,
      token: 'tok',
      seats: [{kind: 'human'}],
      room: ROUTE,
    });
  }

  function stores(): {local: MemoryStorage; session: MemoryStorage} {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('sessionStorage', session);
    return {local, session};
  }

  it("is kept under the signed-in account's prefix, for that account alone", async () => {
    const {local, session} = stores();
    await seated(KENJI);
    expect(seatKeys(local)).toEqual(['u:k1:sengoku-seat']);
    expect(seatKeys(session)).toEqual(['u:k1:sengoku-seat']);
    expect((await page(KENJI)).stashedSeat()).toMatchObject({
      code: 'ABCDE',
      token: 'tok',
    });
    for (const other of [HIRO, GUEST]) {
      expect((await page(other)).stashedSeat()).toBeNull();
    }
  });

  it("is a guest's under the bare key, and no account's", async () => {
    const {local} = stores();
    await seated(GUEST);
    expect(seatKeys(local)).toEqual(['sengoku-seat']);
    expect((await page(GUEST)).stashedSeat()).not.toBeNull();
    expect((await page(KENJI)).stashedSeat()).toBeNull();
  });

  it("is rejoined by its account, and not knocked with by another's", async () => {
    stores();
    await seated(KENJI);
    const back = await lobby('abcde', KENJI);
    expect(back.server.url).toBe(`ws://relay/room/${ROUTE}`);
    back.server.onopen?.();
    expect(back.server.sent).toEqual([{t: 'rejoin', token: 'tok'}]);
    const other = await lobby('abcde', HIRO);
    other.server.onopen?.();
    expect(other.server.sent).not.toContainEqual({t: 'rejoin', token: 'tok'});
  });
});
