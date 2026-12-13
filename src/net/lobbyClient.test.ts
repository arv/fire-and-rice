import {afterEach, describe, expect, it, vi} from 'vitest';
import {defaultLobbyConfig, type ServerLobbyMsg} from '../protocol/lobby.ts';
import {runLobby, type LobbyHooks} from './lobbyClient.ts';

/** The one socket the lobby opens, and a way to speak as the server. */
class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket | undefined;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: {data: string}) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() {
    FakeSocket.last = this;
  }
  send(): void {}
  close(): void {}
  say(msg: ServerLobbyMsg): void {
    this.onmessage?.({data: JSON.stringify(msg)});
  }
}

afterEach(() => vi.unstubAllGlobals());

function host(): {hooks: LobbyHooks; server: FakeSocket} {
  vi.stubGlobal('WebSocket', FakeSocket);
  let hooks: LobbyHooks | undefined;
  void runLobby(
    'ws://relay',
    {mp: 'new', open: false, init: defaultLobbyConfig()},
    {present: h => (hooks = h), signal: new AbortController().signal},
  );
  return {hooks: hooks!, server: FakeSocket.last!};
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
  it('keeps each line under who said it, when the seats are numbered again', () => {
    const {hooks, server} = host();
    // Kenji hosts, a guest sits second, this player third.
    server.say(room(2, ['Kenji', undefined, 'Hiro']));
    server.say({t: 'chat', playerId: 0, text: 'welcome'});
    server.say({t: 'chat', playerId: 1, text: 'hi'});
    server.say({t: 'chat', playerId: 2, text: 'hello'});
    // Kenji leaves: the guest is seat 0 now, this player seat 1.
    server.say(room(1, [undefined, 'Hiro']));
    server.say({t: 'chat', playerId: 0, text: 'where did he go?'});
    expect(
      hooks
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
