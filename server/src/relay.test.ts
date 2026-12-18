import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import type {ServerLobbyMsg} from '../../src/protocol/lobby.ts';
import {setLogSink} from './event.ts';
import {
  ACCOUNT_SOCKET_MAX_MS,
  MAX_CLIENT_FRAME,
  Relay,
  START_LIMIT,
  START_WINDOW_MS,
  type Begun,
  type ConnAccount,
  type RelaySocket,
} from './relay.ts';
import {RoomTable, SOCKET_OPEN, type SeatHolder} from './rooms.ts';

beforeAll(() => setLogSink(() => {}));
afterAll(() => setLogSink(null));

interface Fake extends RelaySocket {
  said: ServerLobbyMsg[];
  closed: boolean;
}

function socket(): Fake {
  const ws: Fake = {
    readyState: SOCKET_OPEN,
    bufferedAmount: 0,
    said: [],
    closed: false,
    send(data) {
      if (typeof data === 'string') ws.said.push(JSON.parse(data));
    },
    close() {
      ws.closed = true;
    },
    terminate() {
      ws.closed = true;
    },
  };
  return ws;
}

const client = {ip: '127.0.0.1', ua: 'test'};

/** A session that outlasts any test. */
const NEVER = Number.MAX_SAFE_INTEGER;

function account(
  userId: string,
  session: string,
  name = userId,
  expiresMs = NEVER,
): ConnAccount {
  return {userId, session, name, expiresMs};
}

/** A lobby whose 'start' hands the table to somewhere else, and answers
 * only when the test says so. */
function handingOverLobby() {
  let answer: ((begun: Begun) => void) | undefined;
  const handed: string[][] = [];
  const relay = new Relay(new RoomTable(), {
    lobby: true,
    begin(room) {
      handed.push(room.seats.map(s => s.token));
      return new Promise<Begun>(resolve => {
        answer = resolve;
      });
    },
  });
  const answerWith = (begun: Begun): Promise<void> => {
    answer!(begun);
    return Promise.resolve();
  };
  return {relay, handed, answerWith};
}

describe('a match handed over to another server', () => {
  it('tells every seat where to go', async () => {
    const {relay, answerWith} = handingOverLobby();
    const hostWs = socket();
    const guestWs = socket();
    const host = relay.open(hostWs, client);
    const guest = relay.open(guestWs, client);
    relay.message(host, JSON.stringify({t: 'create'}));
    const code = (hostWs.said.at(-1) as {code: string}).code;
    relay.message(guest, JSON.stringify({t: 'join', code}));
    relay.message(host, JSON.stringify({t: 'start'}));
    await answerWith({route: 'r', seats: [{kind: 'human'}, {kind: 'human'}]});
    for (const ws of [hostWs, guestWs]) {
      expect(ws.said.at(-1)).toMatchObject({t: 'begin', room: 'r'});
    }
    expect(relay.table.size).toBe(0);
  });

  it('goes back to gathering when someone leaves during the handover', async () => {
    const {relay, handed, answerWith} = handingOverLobby();
    const hostWs = socket();
    const guestWs = socket();
    const host = relay.open(hostWs, client);
    const guest = relay.open(guestWs, client);
    relay.message(host, JSON.stringify({t: 'create'}));
    const code = (hostWs.said.at(-1) as {code: string}).code;
    relay.message(guest, JSON.stringify({t: 'join', code}));
    relay.message(host, JSON.stringify({t: 'start'}));
    // The guest's tab closes while the room object is being made.
    relay.close(guest);
    await answerWith({route: 'r', seats: [{kind: 'human'}, {kind: 'human'}]});
    expect(handed[0]).toHaveLength(2);
    // Nobody was sent off to a match with a missing player...
    expect(hostWs.said.some(m => m.t === 'begin')).toBe(false);
    // ...the host is back at a table of one, and can start again.
    expect(hostWs.said.at(-1)).toMatchObject({t: 'room', code});
    expect(relay.table.getRoom(code)?.seats).toHaveLength(1);
    relay.message(host, JSON.stringify({t: 'start'}));
    expect(handed[1]).toHaveLength(1);
  });
});

describe('a frame off the wire', () => {
  it('is refused, and the socket closed, past the size limit', () => {
    const relay = new Relay(new RoomTable(), {
      lobby: true,
      begin: () => ({seats: []}),
    });
    const ws = socket();
    const conn = relay.open(ws, client);
    relay.message(conn, ' '.repeat(MAX_CLIENT_FRAME + 1));
    expect(ws.said.at(-1)).toMatchObject({t: 'error'});
    expect(ws.closed).toBe(true);
  });
});

describe('names at the table', () => {
  it('shows a signed-in player by name and a guest without one', () => {
    const relay = new Relay(new RoomTable(), {
      lobby: true,
      begin: () => ({seats: []}),
    });
    const hostWs = socket();
    const guestWs = socket();
    const host = relay.open(hostWs, client, account('u1', 's1', 'Kenji'));
    const guest = relay.open(guestWs, client);
    relay.message(host, JSON.stringify({t: 'create', config: {ai: 1}}));
    const code = (hostWs.said.at(-1) as {code: string}).code;
    relay.message(guest, JSON.stringify({t: 'join', code}));
    for (const ws of [hostWs, guestWs]) {
      expect(ws.said.at(-1)).toMatchObject({
        t: 'room',
        seats: [
          {kind: 'human', connected: true, name: 'Kenji'},
          {kind: 'human', connected: true},
        ],
      });
      const seats = (ws.said.at(-1) as {seats: object[]}).seats;
      expect(seats[1]).not.toHaveProperty('name');
    }
    // The name goes with the seat when the host leaves and the guest moves
    // up: nobody is shown under another's name.
    relay.close(host);
    expect(guestWs.said.at(-1)).toMatchObject({
      t: 'room',
      yourSeat: 0,
      seats: [{kind: 'human', connected: true}],
    });
    expect(
      (guestWs.said.at(-1) as {seats: object[]}).seats[0],
    ).not.toHaveProperty('name');
  });
});

describe('signing out', () => {
  function lobby(): Relay {
    return new Relay(new RoomTable(), {
      lobby: true,
      begin: () => ({seats: []}),
    });
  }

  it('closes that session’s sockets at a gathering table, and takes their chairs', () => {
    const relay = lobby();
    const hostWs = socket();
    const otherTabWs = socket();
    const otherDeviceWs = socket();
    const guestWs = socket();
    const host = relay.open(hostWs, client, account('u1', 's1', 'Kenji'));
    const otherTab = relay.open(otherTabWs, client, account('u1', 's1'));
    relay.open(otherDeviceWs, client, account('u1', 's2'));
    const guest = relay.open(guestWs, client);
    relay.message(host, JSON.stringify({t: 'create', config: {ai: 1}}));
    const code = (hostWs.said.at(-1) as {code: string}).code;
    relay.message(guest, JSON.stringify({t: 'join', code}));
    expect(relay.closeSockets({userId: 'u1', session: 's1'})).toBe(2);
    expect(
      [hostWs, otherTabWs, otherDeviceWs, guestWs].map(w => w.closed),
    ).toEqual([true, true, false, false]);
    // The guest is the table now, and nobody is shown under the name.
    expect(guestWs.said.at(-1)).toMatchObject({
      t: 'room',
      yourSeat: 0,
      seats: [{kind: 'human', connected: true}],
    });
    expect(
      (guestWs.said.at(-1) as {seats: object[]}).seats[0],
    ).not.toHaveProperty('name');
    // The socket's own close event, when it comes, changes nothing more.
    const heard = guestWs.said.length;
    relay.close(host);
    relay.close(otherTab);
    expect(guestWs.said).toHaveLength(heard);
    expect(relay.table.getRoom(code)?.seats).toHaveLength(1);
    // Closed once: a second sign-out finds nothing.
    expect(relay.closeSockets({userId: 'u1', session: 's1'})).toBe(0);
  });

  it('closes every session’s sockets when no session is named', () => {
    const relay = lobby();
    const sockets = [socket(), socket(), socket()];
    relay.open(sockets[0]!, client, account('u1', 's1'));
    relay.open(sockets[1]!, client, account('u1', 's2'));
    relay.open(sockets[2]!, client, account('u2', 's3'));
    expect(relay.closeSockets({userId: 'u1'})).toBe(2);
    expect(sockets.map(w => w.closed)).toEqual([true, true, false]);
  });

  it("leaves a seat in a match for the account's own way back", () => {
    const {table, room, relay} = runningMatch([
      {token: 'token-a', userId: 'u1'},
      {token: 'token-b'},
    ]);
    const aWs = socket();
    const bWs = socket();
    const a = relay.open(aWs, client, account('u1', 's1'));
    const b = relay.open(bWs, client);
    relay.message(a, JSON.stringify({t: 'rejoin', token: 'token-a'}));
    relay.message(b, JSON.stringify({t: 'rejoin', token: 'token-b'}));
    expect(relay.closeSockets({userId: 'u1', session: 's1'})).toBe(1);
    expect(aWs.closed).toBe(true);
    expect(room.seats[0]).toMatchObject({connected: false, ws: null});
    expect(bWs.said.at(-1)).toMatchObject({
      t: 'peer',
      playerId: 0,
      connected: false,
    });
    // Signed out, the same browser is a guest (its object says so: see
    // worker/signedOut.ts), and the seat is not its.
    const guestWs = socket();
    const guest = relay.open(guestWs, client);
    relay.message(guest, JSON.stringify({t: 'rejoin', token: 'token-a'}));
    expect(guestWs.said.at(-1)).toEqual({t: 'error', message: 'unknown token'});
    expect(room.seats[0]).toMatchObject({connected: false, ws: null});
    // Signed in again, it sits back down.
    const againWs = socket();
    const again = relay.open(againWs, client, account('u1', 's2'));
    relay.message(again, JSON.stringify({t: 'rejoin', token: 'token-a'}));
    expect(againWs.said.find(m => m.t === 'rejoined')).toMatchObject({
      playerId: 0,
    });
    expect(room.seats[0]).toMatchObject({connected: true, ws: againWs});
    expect(table.findSeatByToken('token-a')?.seat.userId).toBe('u1');
  });
});

describe('a seat belongs to the account that took it', () => {
  it('seats a signed-in player as their account, and a guest as no one', () => {
    const relay = new Relay(new RoomTable(), {
      lobby: true,
      begin: () => Promise.reject(new Error('no')),
    });
    const host = relay.open(socket(), client, account('u1', 's1', 'Kenji'));
    relay.message(host, JSON.stringify({t: 'create'}));
    const code = host.room!.code;
    const guest = relay.open(socket(), client);
    relay.message(guest, JSON.stringify({t: 'join', code}));
    const other = relay.open(socket(), client, account('u2', 's2'));
    relay.message(other, JSON.stringify({t: 'join', code}));
    expect(host.room!.seats.map(s => s.userId)).toEqual([
      'u1',
      undefined,
      'u2',
    ]);
  });

  it("refuses another account's rejoin, and leaves the seat alone", () => {
    const {room, relay} = runningMatch([{token: 'token-a', userId: 'u1'}]);
    const mine = relay.open(socket(), client, account('u1', 's1'));
    relay.message(mine, JSON.stringify({t: 'rejoin', token: 'token-a'}));
    const theirsWs = socket();
    const theirs = relay.open(theirsWs, client, account('u2', 's2'));
    relay.message(theirs, JSON.stringify({t: 'rejoin', token: 'token-a'}));
    expect(theirsWs.said.at(-1)).toEqual({
      t: 'error',
      message: 'unknown token',
    });
    expect(theirs.seat).toBeUndefined();
    expect(room.seats[0]).toMatchObject({connected: true, ws: mine.ws});
  });

  it("refuses a guest's rejoin of an account's seat", () => {
    const {room, relay} = runningMatch([{token: 'token-a', userId: 'u1'}]);
    const guestWs = socket();
    const guest = relay.open(guestWs, client);
    relay.message(guest, JSON.stringify({t: 'rejoin', token: 'token-a'}));
    expect(guestWs.said.at(-1)).toEqual({t: 'error', message: 'unknown token'});
    expect(guest.seat).toBeUndefined();
    expect(room.seats[0]).toMatchObject({connected: false, ws: null});
  });

  it("lets anyone with a guest seat's token rejoin it", () => {
    const {room, relay} = runningMatch([{token: 'token-a'}]);
    const signedIn = relay.open(socket(), client, account('u1', 's1'));
    relay.message(signedIn, JSON.stringify({t: 'rejoin', token: 'token-a'}));
    expect(room.seats[0]).toMatchObject({connected: true, ws: signedIn.ws});
  });
});

/** A match already playing, its seats held as given, with nobody connected. */
function runningMatch(holders: SeatHolder[]) {
  const table = new RoomTable();
  const room = table.createRoom(
    'closed',
    {ai: 0, seed: 1, difficulty: 'normal'},
    'ROOMA',
  );
  for (const h of holders) table.addSeat(room, 'human', null, h);
  table.startMatch(room);
  const relay = new Relay(table, {
    lobby: false,
    begin() {
      throw new Error('no');
    },
  });
  return {table, room, relay};
}

describe('a signed-in socket', () => {
  it(`is closed by its room after ${ACCOUNT_SOCKET_MAX_MS / 3_600_000} hours, its seat kept`, () => {
    const {room, relay} = runningMatch([
      {token: 'token-a', userId: 'u1'},
      {token: 'token-b'},
    ]);
    const aWs = socket();
    const a = relay.open(aWs, client, account('u1', 's1'), 0);
    relay.message(a, JSON.stringify({t: 'rejoin', token: 'token-a'}), 0);
    const guestWs = socket();
    const guest = relay.open(guestWs, client, undefined, 0);
    relay.message(guest, JSON.stringify({t: 'rejoin', token: 'token-b'}), 0);
    const laterWs = socket();
    relay.open(laterWs, client, account('u2', 's2'), 1);

    expect(relay.retireSockets(ACCOUNT_SOCKET_MAX_MS - 1)).toBe(0);
    expect(relay.retireSockets(ACCOUNT_SOCKET_MAX_MS)).toBe(1);
    expect(aWs.closed).toBe(true);
    expect(room.seats[0]).toMatchObject({connected: false, ws: null});
    // A guest's socket keeps no account to sign out; a younger one waits.
    expect(guestWs.closed).toBe(false);
    expect(laterWs.closed).toBe(false);
    // Its page comes back on a new socket, still signed in.
    const again = relay.open(
      socket(),
      client,
      account('u1', 's1'),
      ACCOUNT_SOCKET_MAX_MS,
    );
    relay.message(
      again,
      JSON.stringify({t: 'rejoin', token: 'token-a'}),
      ACCOUNT_SOCKET_MAX_MS,
    );
    expect(room.seats[0]).toMatchObject({connected: true, ws: again.ws});
  });

  it('is closed when its session runs out, sooner than that', () => {
    const {room, relay} = runningMatch([{token: 'token-a', userId: 'u1'}]);
    const ws = socket();
    const a = relay.open(ws, client, account('u1', 's1', 'u1', 1000), 0);
    relay.message(a, JSON.stringify({t: 'rejoin', token: 'token-a'}), 0);
    expect(relay.retireSockets(999)).toBe(0);
    expect(relay.retireSockets(1000)).toBe(1);
    expect(ws.closed).toBe(true);
    expect(room.seats[0]).toMatchObject({connected: false, ws: null});
  });

  it('kept past its session does nothing more as the account', () => {
    const relay = new Relay(new RoomTable(), {
      lobby: true,
      begin: () => Promise.reject(new Error('no')),
    });
    const ws = socket();
    const conn = relay.open(ws, client, account('u1', 's1', 'Kenji', 1000), 0);
    relay.message(conn, JSON.stringify({t: 'create'}), 1000);
    expect(ws.closed).toBe(true);
    expect(conn.room).toBeUndefined();
    expect(relay.table.size).toBe(0);
  });
});

describe('starting matches', () => {
  /** A lobby that counts the matches it begins, each handed elsewhere. */
  function countingLobby() {
    let begun = 0;
    const relay = new Relay(new RoomTable(), {
      lobby: true,
      begin: () => {
        begun++;
        return {route: 'a'.repeat(64), seats: [{kind: 'human'}]};
      },
    });
    /** One table made and started, from `ip`, at `now`, on a fresh socket
     * or on `ws`. */
    const start = (ip: string, now: number, ws = socket()) => {
      const conn = relay.open(ws, {ip, ua: 'test'}, undefined, now);
      relay.message(conn, JSON.stringify({t: 'create', open: false}), now);
      relay.message(conn, JSON.stringify({t: 'start'}), now);
      return ws;
    };
    return {relay, start, begun: () => begun};
  }

  it(`begins at most ${START_LIMIT} from one address in ${START_WINDOW_MS / 60_000} minutes, however many sockets`, () => {
    const {start, begun} = countingLobby();
    for (let i = 0; i < START_LIMIT; i++) start('203.0.113.7', i);
    expect(begun()).toBe(START_LIMIT);
    const ws = start('203.0.113.7', START_LIMIT);
    expect(begun()).toBe(START_LIMIT);
    expect(ws.said.at(-1)).toMatchObject({
      t: 'error',
      message: expect.stringMatching(/too many matches/i),
    });
  });

  it('begins at most the limit from one socket that keeps making tables', () => {
    const {relay, begun} = countingLobby();
    const ws = socket();
    const conn = relay.open(ws, {ip: '203.0.113.7', ua: 'test'}, undefined, 0);
    for (let i = 0; i < 3 * START_LIMIT; i++) {
      relay.message(conn, JSON.stringify({t: 'create', open: false}), i);
      relay.message(conn, JSON.stringify({t: 'start'}), i);
    }
    expect(begun()).toBe(START_LIMIT);
  });

  it('counts an IPv6 /64 as one address', () => {
    const {start, begun} = countingLobby();
    for (let i = 0; i <= START_LIMIT; i++) start(`2001:db8:0:a::${i + 1}`, i);
    expect(begun()).toBe(START_LIMIT);
  });

  it('counts each address on its own', () => {
    const {start, begun} = countingLobby();
    for (let i = 0; i < START_LIMIT; i++) start('203.0.113.7', i);
    start('198.51.100.1', START_LIMIT);
    expect(begun()).toBe(START_LIMIT + 1);
  });

  it('counts no start whose match could not be begun', async () => {
    let tries = 0;
    let fails = true;
    const relay = new Relay(new RoomTable(), {
      lobby: true,
      begin: () => {
        tries++;
        if (fails) return Promise.reject(new Error('room object down'));
        return {route: 'a'.repeat(64), seats: [{kind: 'human'}]};
      },
    });
    const ws = socket();
    const conn = relay.open(ws, {ip: '203.0.113.7', ua: 'test'}, undefined, 0);
    relay.message(conn, JSON.stringify({t: 'create', open: false}), 0);
    for (let i = 0; i < 2 * START_LIMIT; i++) {
      relay.message(conn, JSON.stringify({t: 'start'}), i);
      await Promise.resolve();
      await Promise.resolve();
    }
    expect(tries).toBe(2 * START_LIMIT);
    fails = false;
    relay.message(conn, JSON.stringify({t: 'start'}), 2 * START_LIMIT);
    expect(tries).toBe(2 * START_LIMIT + 1);
    expect(ws.said.at(-1)).toMatchObject({t: 'begin'});
  });

  it('begins again once the oldest start is a window old', () => {
    const {start, begun} = countingLobby();
    for (let i = 0; i < START_LIMIT; i++) start('203.0.113.7', i);
    start('203.0.113.7', START_WINDOW_MS - 1);
    expect(begun()).toBe(START_LIMIT);
    start('203.0.113.7', START_WINDOW_MS);
    expect(begun()).toBe(START_LIMIT + 1);
  });
});
