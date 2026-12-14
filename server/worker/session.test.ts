import {describe, expect, it} from 'vitest';
import {
  SESSION_COOKIE,
  SESSION_MS,
  clearSessionCookie,
  createSession,
  deleteSession,
  hashToken,
  randomToken,
  readCookie,
  readSession,
  sessionCookie,
} from './session.ts';
import {TestD1} from './testD1.ts';

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1);

function withCookie(cookie: string): Request {
  return new Request('https://fireandrice.app/api/me', {headers: {cookie}});
}

function newUser(db: TestD1, id = 'u1', name = 'Kenji'): void {
  db.sqlite
    .prepare(
      'INSERT INTO users (id, created_at, display_name) VALUES (?, ?, ?)',
    )
    .run(id, T0, name);
  db.sqlite
    .prepare('INSERT INTO names (name_key, user_id) VALUES (?, ?)')
    .run(name.toLowerCase(), id);
}

describe('the session cookie', () => {
  it('is a __Host- cookie: HttpOnly, Secure, Lax, the whole site, 90 days', () => {
    const cookie = sessionCookie('tok');
    expect(cookie.startsWith(`${SESSION_COOKIE}=tok;`)).toBe(true);
    const flags = cookie.split('; ').slice(1);
    expect(flags).toEqual(
      expect.arrayContaining([
        'Max-Age=7776000',
        'Path=/',
        'HttpOnly',
        'Secure',
        'SameSite=Lax',
      ]),
    );
    // A __Host- cookie may not name a domain.
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it('is cleared with an empty value and no age', () => {
    expect(clearSessionCookie()).toMatch(/^__Host-session=; Max-Age=0;/);
  });

  it('is read off the Cookie header among others', () => {
    const req = withCookie(`a=1; ${SESSION_COOKIE}=abc; b=2`);
    expect(readCookie(req, SESSION_COOKIE)).toBe('abc');
    expect(readCookie(withCookie('x__Host-session=no'), SESSION_COOKIE)).toBe(
      null,
    );
    expect(readCookie(new Request('https://x/'), SESSION_COOKIE)).toBe(null);
  });
});

describe('tokens', () => {
  it('are 32 random bytes in base64url, never the same twice', () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
  });

  it('are kept as their SHA-256 in hex', async () => {
    expect(await hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });
});

describe('sessions in D1', () => {
  it('store only the hash of the token', async () => {
    const db = new TestD1();
    newUser(db);
    const token = await createSession(db.d1, 'u1', T0);
    const rows = db.sqlite.prepare('SELECT * FROM sessions').all();
    expect(rows).toEqual([
      {
        token_hash: await hashToken(token),
        user_id: 'u1',
        created_at: T0,
        expires_at: T0 + SESSION_MS,
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('name their account, and nobody for a token never issued', async () => {
    const db = new TestD1();
    newUser(db);
    const token = await createSession(db.d1, 'u1', T0);
    const cookie = `${SESSION_COOKIE}=${token}`;
    expect(await readSession(db.d1, withCookie(cookie), T0 + 1)).toEqual({
      userId: 'u1',
      name: 'Kenji',
      avatar: null,
      tokenHash: await hashToken(token),
      expiresMs: T0 + SESSION_MS,
      renewed: false,
    });
    expect(
      await readSession(db.d1, withCookie(`${SESSION_COOKIE}=forged`), T0),
    ).toBe(null);
    // The stored hash itself is no token.
    const hash = await hashToken(token);
    expect(
      await readSession(db.d1, withCookie(`${SESSION_COOKIE}=${hash}`), T0),
    ).toBe(null);
  });

  it('are renewed to 90 days when used a day or more later', async () => {
    const db = new TestD1();
    newUser(db);
    const token = await createSession(db.d1, 'u1', T0);
    const req = withCookie(`${SESSION_COOKIE}=${token}`);
    expect(await readSession(db.d1, req, T0 + DAY - 1)).toMatchObject({
      renewed: false,
    });
    const later = T0 + 30 * DAY;
    expect(await readSession(db.d1, req, later)).toMatchObject({
      renewed: true,
      expiresMs: later + SESSION_MS,
    });
    expect(
      db.sqlite.prepare('SELECT expires_at AS e FROM sessions').get(),
    ).toEqual({e: later + SESSION_MS});
    // Not renewed when asked not to (the relay's read).
    expect(await readSession(db.d1, req, later + 2 * DAY, false)).toMatchObject(
      {renewed: false, expiresMs: later + SESSION_MS},
    );
  });

  it('end after 90 days unused, and the row goes', async () => {
    const db = new TestD1();
    newUser(db);
    const token = await createSession(db.d1, 'u1', T0);
    const req = withCookie(`${SESSION_COOKIE}=${token}`);
    expect(await readSession(db.d1, req, T0 + SESSION_MS)).toBe(null);
    expect(db.sqlite.prepare('SELECT * FROM sessions').all()).toEqual([]);
  });
});

describe('ending a session', () => {
  it('answers whose it was, once', async () => {
    const db = new TestD1();
    newUser(db);
    const token = await createSession(db.d1, 'u1', T0);
    const hash = await hashToken(token);
    await deleteSession(db.d1, hash);
    expect(
      await readSession(db.d1, withCookie(`${SESSION_COOKIE}=${token}`), T0),
    ).toBe(null);
  });
});
