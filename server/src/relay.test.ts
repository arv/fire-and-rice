import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import type {ServerLobbyMsg} from '../../src/protocol/lobby.ts';
import {setLogSink} from './event.ts';
import {
  MAX_CLIENT_FRAME,
  Relay,
  type Begun,
  type RelaySocket,
} from './relay.ts';
import {RoomTable, SOCKET_OPEN} from './rooms.ts';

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
    const host = relay.open(hostWs, client, 'Kenji');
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
