import {describe, expect, it} from 'vitest';
import {movedHome, relayOrigin, sameOrigin} from './origin.ts';

const ORIGIN = 'https://fireandrice.app';

describe('the Origin check on state-changing requests', () => {
  const at = (init: RequestInit): Request =>
    new Request(`${ORIGIN}/auth/logout`, {method: 'POST', ...init});

  it('passes a request from a page of this site', () => {
    expect(sameOrigin(at({headers: {origin: ORIGIN}}))).toBe(true);
  });

  it('refuses another site, a look-alike, another scheme or port, and none', () => {
    for (const origin of [
      'https://evil.example',
      'https://fireandrice.app.evil.example',
      'http://fireandrice.app',
      'https://fireandrice.app:8443',
      'null',
    ])
      expect(sameOrigin(at({headers: {origin}}))).toBe(false);
    expect(sameOrigin(at({}))).toBe(false);
  });
});

describe('the Origin check on relay sockets', () => {
  const socket = (url: string, origin?: string): Request =>
    new Request(url, {
      headers: {upgrade: 'websocket', ...(origin ? {origin} : {})},
    });
  const WORKERS = 'https://fire-and-rice.someone.workers.dev';

  it('lets the game’s own pages open one', () => {
    expect(relayOrigin(socket(`${ORIGIN}/relay`, ORIGIN))).toBe('player');
    expect(relayOrigin(socket(`${WORKERS}/relay`, WORKERS))).toBe('player');
    // A page on the old host dialling the new one, as after the move.
    expect(relayOrigin(socket(`${WORKERS}/relay`, ORIGIN))).toBe('player');
  });

  it('lets a local dev page play as the player only on a local server', () => {
    for (const dev of [
      'http://localhost:5173',
      'http://localhost:8787',
      'http://127.0.0.1:4173',
      'http://[::1]:5173',
    ]) {
      expect(relayOrigin(socket('http://localhost:8787/relay', dev))).toBe(
        'player',
      );
      // Any page served on localhost could be one: to the real game it
      // is a guest, whose cookie is never read.
      expect(relayOrigin(socket(`${ORIGIN}/relay`, dev))).toBe('guest');
      expect(relayOrigin(socket(`${WORKERS}/relay`, dev))).toBe('guest');
    }
  });

  it('refuses any other site, and a socket with no Origin', () => {
    for (const origin of [
      'https://evil.example',
      'https://fireandrice.app.evil.example',
      'http://fireandrice.app',
      // Someone else's workers.dev host is not ours.
      'https://evil.someone.workers.dev',
      'http://localhost.evil.example:80',
      'https://localhost:5173',
      'null',
    ])
      expect(relayOrigin(socket(`${ORIGIN}/relay`, origin))).toBeNull();
    expect(
      relayOrigin(
        socket(`${WORKERS}/relay`, 'https://other.someone.workers.dev'),
      ),
    ).toBeNull();
    expect(relayOrigin(socket(`${ORIGIN}/relay`))).toBeNull();
  });
});

describe('the move from workers.dev', () => {
  const WORKERS = 'https://fire-and-rice.someone.workers.dev';

  it('sends page loads and the game’s files home', () => {
    for (const path of [
      '/',
      '/?mp=ABCD',
      '/assets/a.js',
      '/auth/google',
      '/api/me',
      '/relayx',
    ])
      expect(movedHome(new URL(WORKERS + path))).toBe(true);
  });

  it('leaves the relay, /health and the service worker answering where they are', () => {
    for (const path of ['/relay', '/relay/room/ab', '/health', '/sw.js'])
      expect(movedHome(new URL(WORKERS + path))).toBe(false);
  });

  it('leaves the home host and local dev alone', () => {
    expect(movedHome(new URL(`${ORIGIN}/`))).toBe(false);
    expect(movedHome(new URL('http://localhost:8787/'))).toBe(false);
    expect(movedHome(new URL('https://workers.dev.evil.example/'))).toBe(false);
  });
});
