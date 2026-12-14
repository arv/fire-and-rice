import {describe, expect, it} from 'vitest';
import type {Me, NameCheck} from '../../src/protocol/account.ts';
import type {SocketsOf} from '../src/relay.ts';
import {accountRoute, type AccountEnv} from './accountRoutes.ts';
import {NAME_HOLD_MS, SIGNUP_COOKIE, SIGNUP_MS} from './accounts.ts';
import {base64url, hashToken, SESSION_COOKIE} from './session.ts';
import {TestD1} from './testD1.ts';

const ORIGIN = 'https://fireandrice.app';
const CLIENT_ID = 'client-123';
const T0 = Date.UTC(2026, 11, 13, 12);
const DAY = 24 * 60 * 60 * 1000;

function idToken(sub: string, now: number): string {
  const part = (o: unknown): string =>
    base64url(new TextEncoder().encode(JSON.stringify(o)));
  return `${part({alg: 'RS256'})}.${part({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub,
    exp: now / 1000 + 3600,
  })}.c2ln`;
}

/** A Worker's worth of accounts over a fresh database, with a rate limit
 * that can be told to refuse. */
function setUp(): {db: TestD1; env: AccountEnv; limited: {on: boolean}} {
  const db = new TestD1();
  const limited = {on: false};
  const env: AccountEnv = {
    DB: db.d1,
    GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: 'shh',
    NAME_LIMIT: {limit: async () => ({success: !limited.on})},
  };
  return {db, env, limited};
}

/** Dice that roll the same numbers every time. */
function dice(): (n: number) => number {
  let i = 0;
  return n => (i++ * 7919) % n;
}

/** The names table as rows of key, owner and whether it is held. */
function names(
  db: TestD1,
): {name_key: string; user_id: string; held: boolean}[] {
  return (
    db.sqlite
      .prepare(
        'SELECT name_key, user_id, held_until IS NOT NULL AS held FROM names ORDER BY name_key',
      )
      .all() as {name_key: string; user_id: string; held: number}[]
  ).map(r => ({...r, held: r.held === 1}));
}

function userId(db: TestD1, name: string): string {
  return (
    db.sqlite
      .prepare('SELECT id FROM users WHERE display_name = ?')
      .get(name) as {id: string}
  ).id;
}

/**
 * The database with its first `n` batches held until all `n` have been
 * asked for, so that racing requests have each looked before any of them
 * writes: the worst order, every time.
 */
function racing(db: TestD1, n: number): D1Database {
  let waiting: (() => void)[] = [];
  const d1 = db.d1;
  return new Proxy(d1, {
    get(target, key) {
      if (key !== 'batch') return Reflect.get(target, key, target) as unknown;
      return async (statements: D1PreparedStatement[]) => {
        if (n > 0) {
          n--;
          await new Promise<void>(go => {
            waiting.push(go);
            if (n === 0) {
              for (const g of waiting) g();
              waiting = [];
            }
          });
        }
        return target.batch(statements);
      };
    },
  });
}

function count(db: TestD1, table: string): number {
  return (
    db.sqlite.prepare(`SELECT count(*) AS n FROM ${table}`).get() as {n: number}
  ).n;
}

/** The value of one cookie a response sets, as `name=value`. */
function setCookie(res: Response, name: string): string | undefined {
  return res.headers
    .getSetCookie()
    .find(c => c.startsWith(`${name}=`))
    ?.split(';')[0];
}

/** Through Google and back as `sub`: where the browser was sent, and the
 * session or sign-up cookie it was given. */
async function viaGoogle(
  env: AccountEnv,
  sub: string,
  now = T0,
  returnTo = '/#multiplayer',
): Promise<{location: string; session?: string; signup?: string}> {
  const start = await accountRoute(
    new Request(`${ORIGIN}/auth/google?return=${encodeURIComponent(returnTo)}`),
    env,
    {now},
  );
  const state = new URL(start!.headers.get('location')!).searchParams.get(
    'state',
  )!;
  const oauth = setCookie(start!, '__Host-oauth')!;
  const res = (await accountRoute(
    new Request(`${ORIGIN}/auth/google/callback?state=${state}&code=c0de`, {
      headers: {cookie: oauth},
    }),
    env,
    {
      now,
      random: dice(),
      fetch: (async () =>
        Response.json({id_token: idToken(sub, now)})) as typeof fetch,
    },
  ))!;
  expect(res.status).toBe(303);
  const session = setCookie(res, SESSION_COOKIE);
  const signup = setCookie(res, SIGNUP_COOKIE);
  return {
    location: res.headers.get('location')!,
    ...(session ? {session} : {}),
    ...(signup ? {signup} : {}),
  };
}

async function signUp(
  env: AccountEnv,
  signup: string,
  name: string,
  now = T0,
  origin = ORIGIN,
): Promise<{status: number; body: unknown; session?: string}> {
  const res = (await accountRoute(
    new Request(`${ORIGIN}/api/signup`, {
      method: 'POST',
      headers: {'cookie': signup, origin, 'content-type': 'application/json'},
      body: JSON.stringify({name}),
    }),
    env,
    {now, random: dice()},
  ))!;
  const session = setCookie(res, SESSION_COOKIE);
  return {
    status: res.status,
    body: await res.json(),
    ...(session ? {session} : {}),
  };
}

/** A player with an account and a session: signed up the first time,
 * signed in after. */
async function signIn(
  env: AccountEnv,
  sub: string,
  name = `Player ${sub}`,
  now = T0,
): Promise<string> {
  const back = await viaGoogle(env, sub, now);
  if (back.session) return back.session;
  const made = await signUp(env, back.signup!, name, now);
  expect(made.status).toBe(200);
  return made.session!;
}

async function me(env: AccountEnv, cookie?: string, now = T0): Promise<Me> {
  const res = await accountRoute(
    new Request(`${ORIGIN}/api/me`, cookie ? {headers: {cookie}} : {}),
    env,
    {now, random: dice()},
  );
  return (await res!.json()) as Me;
}

async function rename(
  env: AccountEnv,
  cookie: string,
  name: string,
  now = T0,
): Promise<{status: number; body: Me | NameCheck}> {
  const res = await accountRoute(
    new Request(`${ORIGIN}/api/me/name`, {
      method: 'PUT',
      headers: {cookie, 'origin': ORIGIN, 'content-type': 'application/json'},
      body: JSON.stringify({name}),
    }),
    env,
    {now, random: dice()},
  );
  return {status: res!.status, body: (await res!.json()) as Me | NameCheck};
}

async function lookUp(
  env: AccountEnv,
  cookie: string | null,
  name: string,
  now = T0,
): Promise<{status: number; body: unknown}> {
  const res = await accountRoute(
    new Request(
      `${ORIGIN}/api/names/${encodeURIComponent(name)}`,
      cookie ? {headers: {cookie}} : {},
    ),
    env,
    {now, random: dice()},
  );
  return {status: res!.status, body: await res!.json()};
}

describe('the Origin check on state-changing requests', () => {
  it('guards every state-changing route, before it does anything', async () => {
    const {db, env} = setUp();
    const session = await signIn(env, 'g1', 'Kenji');
    const {signup} = await viaGoogle(env, 'g2');
    for (const [path, method, cookie, body] of [
      ['/auth/logout', 'POST', session, null],
      ['/api/me/name', 'PUT', session, '{"name":"Evil"}'],
      ['/api/signup', 'POST', signup!, '{"name":"Evil"}'],
      ['/api/anything', 'DELETE', session, null],
    ] as const) {
      const res = await accountRoute(
        new Request(`${ORIGIN}${path}`, {
          method,
          headers: {cookie, origin: 'https://evil.example'},
          body,
        }),
        env,
      );
      expect(res!.status).toBe(403);
    }
    // Nothing happened: still signed in as Kenji, the sign-up still waits.
    expect(await me(env, session)).toEqual({
      signedIn: true,
      id: userId(db, 'Kenji'),
      name: 'Kenji',
    });
    expect(count(db, 'users')).toBe(1);
    expect(count(db, 'signups')).toBe(1);
  });

  it('lets reads through without one', async () => {
    const {env} = setUp();
    const res = await accountRoute(new Request(`${ORIGIN}/api/me`), env);
    expect(res!.status).toBe(200);
  });
});

describe('a first sign-in', () => {
  it('makes no account yet: a sign-up waits, and the page asks for a name', async () => {
    const {db, env} = setUp();
    const back = await viaGoogle(env, 'g1');
    expect(back.location).toBe('/#multiplayer');
    expect(back.session).toBeUndefined();
    expect(back.signup).toBeDefined();
    expect(count(db, 'users')).toBe(0);
    expect(count(db, 'credentials')).toBe(0);
    expect(count(db, 'sessions')).toBe(0);
    expect(db.sqlite.prepare('SELECT * FROM signups').all()).toEqual([
      expect.objectContaining({
        kind: 'google',
        subject: 'g1',
        return_to: '/#multiplayer',
        expires_at: T0 + SIGNUP_MS,
      }),
    ]);
    // Only the token's hash is kept.
    const token = back.signup!.split('=')[1]!;
    expect(
      JSON.stringify(db.sqlite.prepare('SELECT * FROM signups').all()),
    ).not.toContain(token);
    const asked = await me(env, back.signup);
    expect(asked).toMatchObject({signedIn: false, canSignIn: true});
    const offered = (asked as {signup: {suggestion: string}}).signup.suggestion;
    expect(offered).toMatch(/^[A-Z][a-z]+ \d{4}$/);
    expect(await lookUp(env, back.signup!, offered)).toMatchObject({
      body: {status: 'free'},
    });
  });

  it('makes the user, its credential and a session in one go when named', async () => {
    const {db, env} = setUp();
    const {signup} = await viaGoogle(env, 'g1', T0, '/?x=1#campaign');
    const made = await signUp(env, signup!, '  Kenji ');
    expect(made.status).toBe(200);
    const id = userId(db, 'Kenji');
    expect(made.body).toEqual({
      signedIn: true,
      id,
      name: 'Kenji',
      returnTo: '/?x=1#campaign',
    });
    expect(await me(env, made.session)).toEqual({
      signedIn: true,
      id,
      name: 'Kenji',
    });
    expect(count(db, 'signups')).toBe(0);
    // Only Google's sub is kept of the Google account.
    expect(
      db.sqlite.prepare('SELECT kind, subject, data FROM credentials').all(),
    ).toEqual([{kind: 'google', subject: 'g1', data: null}]);
    // The sign-up is spent.
    expect((await signUp(env, signup!, 'Hiro')).status).toBe(401);
  });

  it('writes nothing when the name was just taken', async () => {
    const {db, env} = setUp();
    await signIn(env, 'g1', 'Kenji');
    const {signup} = await viaGoogle(env, 'g2');
    const tried = await signUp(env, signup!, 'KENJI');
    expect(tried.status).toBe(409);
    expect(tried.body).toMatchObject({status: 'taken'});
    expect(tried.session).toBeUndefined();
    expect(count(db, 'users')).toBe(1);
    expect(count(db, 'credentials')).toBe(1);
    expect(count(db, 'sessions')).toBe(1);
    expect(count(db, 'signups')).toBe(1);
    // ...and the sign-up can go on with another name.
    expect((await signUp(env, signup!, 'Hiro')).status).toBe(200);
  });

  it('lets exactly one of two sign-ups racing for a name in', async () => {
    const {db, env} = setUp();
    const one = await viaGoogle(env, 'g1');
    const two = await viaGoogle(env, 'g2');
    env.DB = racing(db, 2);
    const results = await Promise.all([
      signUp(env, one.signup!, 'Kenji'),
      signUp(env, two.signup!, 'ｋｅｎｊｉ'),
    ]);
    expect(results.map(r => r.status).sort((x, y) => x - y)).toEqual([
      200, 409,
    ]);
    expect(count(db, 'users')).toBe(1);
    expect(count(db, 'credentials')).toBe(1);
    expect(count(db, 'sessions')).toBe(1);
    expect(count(db, 'signups')).toBe(1);
    expect(names(db)).toEqual([
      {
        name_key: 'kenji',
        user_id: (
          db.sqlite.prepare('SELECT id FROM users').get() as {id: string}
        ).id,
        held: false,
      },
    ]);
  });

  it('writes nothing over a name held from a rename', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    await rename(env, a, 'Hiro');
    const {signup} = await viaGoogle(env, 'g2');
    expect((await signUp(env, signup!, 'Kenji')).status).toBe(409);
    expect(count(db, 'users')).toBe(1);
    expect(count(db, 'sessions')).toBe(1);
  });

  it('takes a name whose hold has run out', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    await rename(env, a, 'Hiro');
    const late = T0 + NAME_HOLD_MS;
    const {signup} = await viaGoogle(env, 'g2', late);
    expect((await signUp(env, signup!, 'kenji', late)).status).toBe(200);
    expect(names(db)).toEqual([
      {name_key: 'hiro', user_id: userId(db, 'Hiro'), held: false},
      {name_key: 'kenji', user_id: userId(db, 'kenji'), held: false},
    ]);
  });

  it('refuses a name that breaks the rules, on the server', async () => {
    const {db, env} = setUp();
    const {signup} = await viaGoogle(env, 'g1');
    const tried = await signUp(env, signup!, 'Ken​ji');
    expect(tried.status).toBe(400);
    expect(tried.body).toMatchObject({status: 'invalid'});
    expect(count(db, 'users')).toBe(0);
  });

  it('expires when left at the form', async () => {
    const {db, env} = setUp();
    const {signup} = await viaGoogle(env, 'g1');
    const late = T0 + SIGNUP_MS;
    expect(await me(env, signup, late)).toEqual({
      signedIn: false,
      canSignIn: true,
    });
    expect((await signUp(env, signup!, 'Kenji', late)).status).toBe(401);
    expect(count(db, 'users')).toBe(0);
    // The next sign-up sweeps it away.
    await viaGoogle(env, 'g2', late);
    expect(db.sqlite.prepare('SELECT subject FROM signups').all()).toEqual([
      {subject: 'g2'},
    ]);
  });

  it('finished twice (two tabs) makes one account', async () => {
    const {db, env} = setUp();
    const one = await viaGoogle(env, 'g1');
    const two = await viaGoogle(env, 'g1');
    expect((await signUp(env, one.signup!, 'Kenji')).status).toBe(200);
    const again = await signUp(env, two.signup!, 'Hiro');
    expect(again.status).toBe(200);
    expect(await me(env, again.session)).toEqual({
      signedIn: true,
      id: userId(db, 'Kenji'),
      name: 'Kenji',
    });
    expect(count(db, 'users')).toBe(1);
    expect(count(db, 'signups')).toBe(0);
  });
});

describe('signing in again', () => {
  it('finds the same account and lands on the return path', async () => {
    const {db, env} = setUp();
    const first = await signIn(env, 'g1', 'Kenji');
    const back = await viaGoogle(env, 'g1', T0 + DAY, '/?mp=AB#multiplayer');
    expect(back.location).toBe('/?mp=AB#multiplayer');
    expect(back.signup).toBeUndefined();
    expect(await me(env, back.session, T0 + DAY)).toEqual(
      await me(env, first, T0 + DAY),
    );
    expect(count(db, 'users')).toBe(1);
    expect(
      db.sqlite.prepare('SELECT last_used_at AS t FROM credentials').get(),
    ).toEqual({t: T0 + DAY});
  });

  it('sends the player to a safe place when asked to go elsewhere', async () => {
    const {env} = setUp();
    await signIn(env, 'g1');
    for (const evil of [
      '//evil.example/',
      '/\\evil.example',
      'https://evil.example',
    ])
      expect((await viaGoogle(env, 'g1', T0, evil)).location).toBe('/');
  });

  it('percent-encodes a return path that is not plain ASCII', async () => {
    const {env} = setUp();
    await signIn(env, 'g1');
    expect((await viaGoogle(env, 'g1', T0, '/?n=健 二')).location).toBe(
      '/?n=%E5%81%A5%20%E4%BA%8C',
    );
  });

  it('sends the player back without a session when the state is wrong', async () => {
    const {db, env} = setUp();
    const res = await accountRoute(
      new Request(`${ORIGIN}/auth/google/callback?state=x&code=y`),
      env,
      {fetch: (async () => Response.json({})) as typeof fetch},
    );
    expect(res!.status).toBe(303);
    expect(res!.headers.get('location')).toBe('/');
    expect(setCookie(res!, SESSION_COOKIE)).toBeUndefined();
    expect(setCookie(res!, SIGNUP_COOKIE)).toBeUndefined();
    expect(count(db, 'signups')).toBe(0);
  });

  it('is not offered where no Google client is set up', async () => {
    const {env} = setUp();
    delete env.GOOGLE_CLIENT_SECRET;
    expect(await me(env)).toEqual({signedIn: false, canSignIn: false});
    const res = await accountRoute(new Request(`${ORIGIN}/auth/google`), env);
    expect(res!.status).toBe(503);
  });

  it('signs out: the session row goes and the cookie is cleared', async () => {
    const {db, env} = setUp();
    const cookie = await signIn(env, 'g1');
    const res = await accountRoute(
      new Request(`${ORIGIN}/auth/logout`, {
        method: 'POST',
        headers: {cookie, origin: ORIGIN},
      }),
      env,
    );
    expect(res!.status).toBe(204);
    expect(res!.headers.get('set-cookie')).toMatch(
      /^__Host-session=; Max-Age=0/,
    );
    expect(count(db, 'sessions')).toBe(0);
    expect(await me(env, cookie)).toEqual({signedIn: false, canSignIn: true});
  });

  it('signs out: that session’s sockets are closed, and then its row goes', async () => {
    const {db, env} = setUp();
    const cookie = await signIn(env, 'g1');
    await signIn(env, 'g1'); // another device, another session
    const asked: {of: SocketsOf; sessions: number}[] = [];
    const logout = (closeSockets: (of: SocketsOf) => Promise<void>) =>
      accountRoute(
        new Request(`${ORIGIN}/auth/logout`, {
          method: 'POST',
          headers: {cookie, origin: ORIGIN},
        }),
        env,
        {closeSockets},
      );
    const res = await logout(async of => {
      asked.push({of, sessions: count(db, 'sessions')});
    });
    expect(res!.status).toBe(204);
    const session = await hashToken(cookie.split('=')[1]!);
    const userId = (
      db.sqlite.prepare('SELECT id FROM users').get() as {id: string}
    ).id;
    // Asked while the row is still there (two: this device's and the
    // other's), which goes only after.
    expect(asked).toEqual([{of: {userId, session}, sessions: 2}]);
    expect(count(db, 'sessions')).toBe(1);
    // An ended session has no sockets left to close.
    expect(
      (await logout(async of => void asked.push({of, sessions: -1})))!.status,
    ).toBe(204);
    expect(asked).toHaveLength(1);
  });

  it('stays signed in, to try again, when the sockets cannot be closed', async () => {
    const {db, env} = setUp();
    const cookie = await signIn(env, 'g1');
    const logout = (closeSockets: () => Promise<void>) =>
      accountRoute(
        new Request(`${ORIGIN}/auth/logout`, {
          method: 'POST',
          headers: {cookie, origin: ORIGIN},
        }),
        env,
        {closeSockets},
      );
    const failed = await logout(() => Promise.reject(new Error('lobby away')));
    expect(failed!.status).toBe(503);
    expect(failed!.headers.get('set-cookie')).toBeNull();
    expect(count(db, 'sessions')).toBe(1);
    expect(await me(env, cookie)).toMatchObject({signedIn: true});
    // The next try closes them, and only then is the player signed out.
    const again = await logout(async () => {});
    expect(again!.status).toBe(204);
    expect(again!.headers.get('set-cookie')).toMatch(/^__Host-session=;/);
    expect(count(db, 'sessions')).toBe(0);
  });

  it('sends the cookie again when using the session renewed it', async () => {
    const {env} = setUp();
    const cookie = await signIn(env, 'g1');
    const at = async (now: number): Promise<string | null> =>
      (await accountRoute(
        new Request(`${ORIGIN}/api/me`, {headers: {cookie}}),
        env,
        {now},
      ))!.headers.get('set-cookie');
    expect(await at(T0 + 1)).toBe(null);
    expect(await at(T0 + 2 * DAY)).toBe(
      `${cookie}; Max-Age=7776000; Path=/; HttpOnly; Secure; SameSite=Lax`,
    );
  });
});

describe('display names', () => {
  it('are unique on their folded form', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    const b = await signIn(env, 'g2', 'Hiro');
    for (const taken of ['kenji', 'ＫＥＮＪＩ', ' KENJI ']) {
      expect((await lookUp(env, b, taken)).body).toMatchObject({
        status: 'taken',
      });
      const tried = await rename(env, b, taken);
      expect(tried.status).toBe(409);
      expect(tried.body).toMatchObject({status: 'taken'});
    }
    expect(await me(env, a)).toEqual({
      signedIn: true,
      id: userId(db, 'Kenji'),
      name: 'Kenji',
    });
    expect(await me(env, b)).toEqual({
      signedIn: true,
      id: userId(db, 'Hiro'),
      name: 'Hiro',
    });
  });

  it('offer a free variant of a taken name', async () => {
    const {env} = setUp();
    await signIn(env, 'g1', 'Kenji');
    const b = await signIn(env, 'g2', 'Hiro');
    const {body} = await lookUp(env, b, 'Kenji');
    const suggestion = (body as {suggestion: string}).suggestion;
    expect(suggestion).toMatch(/^Kenji \d+$/);
    expect(await lookUp(env, b, suggestion)).toMatchObject({
      body: {status: 'free'},
    });
  });

  it('are checked on the server', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    for (const bad of ['k', 'Ken​ji', 'a'.repeat(21), '!!']) {
      const tried = await rename(env, a, bad);
      expect(tried.status).toBe(400);
      expect(tried.body).toMatchObject({status: 'invalid'});
      expect(await lookUp(env, a, bad)).toMatchObject({
        body: {status: 'invalid'},
      });
    }
    expect(await me(env, a)).toEqual({
      signedIn: true,
      id: userId(db, 'Kenji'),
      name: 'Kenji',
    });
  });

  it('may change case: the name is still its owner’s, and nothing is held', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'kenji');
    expect(await lookUp(env, a, 'Kenji')).toMatchObject({
      body: {status: 'free'},
    });
    expect(await rename(env, a, 'Kenji')).toMatchObject({status: 200});
    expect(names(db)).toEqual([
      {name_key: 'kenji', user_id: userId(db, 'Kenji'), held: false},
    ]);
  });

  it('let go by a rename are held for the old owner for 30 days', async () => {
    const {env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    const b = await signIn(env, 'g2', 'Hiro');
    const t = T0 + DAY;
    await rename(env, a, 'Taro', t);
    expect(await rename(env, b, 'Kenji', t + DAY)).toMatchObject({
      status: 409,
    });
    expect((await lookUp(env, b, 'kenji', t + 29 * DAY)).body).toMatchObject({
      status: 'taken',
    });
    expect((await lookUp(env, b, 'kenji', t + NAME_HOLD_MS)).body).toEqual({
      status: 'free',
    });
    expect(await rename(env, b, 'Kenji', t + NAME_HOLD_MS)).toMatchObject({
      status: 200,
    });
  });

  it('held may be taken back by their owner', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    await rename(env, a, 'Hiro');
    expect(await rename(env, a, 'KENJI', T0 + DAY)).toMatchObject({
      status: 200,
    });
    // Hiro is held now, Kenji current again.
    const id = userId(db, 'KENJI');
    expect(names(db)).toEqual([
      {name_key: 'hiro', user_id: id, held: true},
      {name_key: 'kenji', user_id: id, held: false},
    ]);
  });

  it('are refused cleanly when a rename lost a race', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Hiro');
    // Another account takes the name between the look and the leap.
    db.sqlite.exec(
      `INSERT INTO users (id, created_at, display_name) VALUES ('x', 0, 'Kenji');
       INSERT INTO names (name_key, user_id) VALUES ('kenji', 'x');`,
    );
    expect(await rename(env, a, 'Kenji')).toMatchObject({status: 409});
    expect(await me(env, a)).toEqual({
      signedIn: true,
      id: userId(db, 'Hiro'),
      name: 'Hiro',
    });
    expect(names(db)).toEqual([
      {name_key: 'hiro', user_id: userId(db, 'Hiro'), held: false},
      {name_key: 'kenji', user_id: 'x', held: false},
    ]);
  });

  it('raced for by two renames go to exactly one', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Hiro');
    const b = await signIn(env, 'g2', 'Taro');
    env.DB = racing(db, 2);
    const results = await Promise.all([
      rename(env, a, 'Kenji'),
      rename(env, b, 'ＫＥＮＪＩ'),
    ]);
    expect(results.map(r => r.status).sort((x, y) => x - y)).toEqual([
      200, 409,
    ]);
    const winner = results[0]!.status === 200 ? 'Kenji' : 'ＫＥＮＪＩ';
    const loser = winner === 'Kenji' ? b : a;
    expect(await me(env, loser)).toMatchObject({signedIn: true});
    expect(names(db).filter(n => n.name_key === 'kenji')).toEqual([
      {name_key: 'kenji', user_id: userId(db, winner), held: false},
    ]);
    // The loser keeps its name, and holds nothing.
    expect(names(db).filter(n => n.held)).toEqual([
      {
        name_key: winner === 'Kenji' ? 'hiro' : 'taro',
        user_id: userId(db, winner),
        held: true,
      },
    ]);
  });

  it('raced for by two renames of one account leave it one name', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Hiro');
    env.DB = racing(db, 2);
    const results = await Promise.all([
      rename(env, a, 'Kenji'),
      rename(env, a, 'Taro'),
    ]);
    expect(results.map(r => r.status)).toEqual([200, 200]);
    // Whichever came last is its name; the other two are held for it.
    const {name} = (await me(env, a)) as {name: string};
    const id = userId(db, name);
    expect(names(db)).toEqual(
      ['hiro', 'kenji', 'taro'].map(key => ({
        name_key: key,
        user_id: id,
        held: key !== name.toLowerCase(),
      })),
    );
  });

  it('written another way stay the account’s current name when a rename got in first', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Hiro');
    // The case-only write waits until the other rename has committed: it
    // has looked at the current name, and that look is now stale.
    let renamed: () => void = () => {};
    const committed = new Promise<void>(go => (renamed = go));
    const d1 = db.d1;
    env.DB = new Proxy(d1, {
      get(target, key) {
        if (key !== 'prepare')
          return Reflect.get(target, key, target) as unknown;
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!sql.startsWith('UPDATE users SET display_name = ?1'))
            return statement;
          return {
            bind: (...args: unknown[]) => {
              const bound = statement.bind(...args);
              return {
                run: async () => {
                  await committed;
                  return bound.run();
                },
              };
            },
          };
        };
      },
    });
    const caseOnly = rename(env, a, 'HIRO');
    await Promise.resolve();
    const other = await rename({...env, DB: d1}, a, 'Kenji');
    renamed();
    expect(other.status).toBe(200);
    expect((await caseOnly).status).toBe(200);
    // Whatever it shows is the name it holds.
    const {name} = (await me(env, a)) as {name: string};
    const current = names(db).filter(n => !n.held);
    expect(current).toEqual([
      {name_key: name.toLowerCase(), user_id: userId(db, name), held: false},
    ]);
  });

  it('held by one account stay its own against a rename and a sign-up racing for it', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    const b = await signIn(env, 'g2', 'Taro');
    await rename(env, a, 'Hiro');
    const {signup} = await viaGoogle(env, 'g3');
    env.DB = racing(db, 3);
    const results = await Promise.all([
      rename(env, b, 'kenji'),
      signUp(env, signup!, 'KENJI'),
      rename(env, a, 'Kenji'),
    ]);
    expect(results.map(r => r.status)).toEqual([409, 409, 200]);
    const id = userId(db, 'Kenji');
    expect(names(db)).toEqual([
      {name_key: 'hiro', user_id: id, held: true},
      {name_key: 'kenji', user_id: id, held: false},
      {name_key: 'taro', user_id: userId(db, 'Taro'), held: false},
    ]);
  });

  it('held and run out go to exactly one of two claims', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    const b = await signIn(env, 'g2', 'Taro');
    await rename(env, a, 'Hiro');
    const {signup} = await viaGoogle(env, 'g3', T0 + NAME_HOLD_MS);
    env.DB = racing(db, 2);
    const results = await Promise.all([
      signUp(env, signup!, 'Kenji', T0 + NAME_HOLD_MS),
      rename(env, b, 'kenji', T0 + NAME_HOLD_MS),
    ]);
    expect(results.map(r => r.status).sort((x, y) => x - y)).toEqual([
      200, 409,
    ]);
    const kenji = names(db).filter(n => n.name_key === 'kenji');
    expect(kenji).toHaveLength(1);
    expect(kenji[0]!.held).toBe(false);
    expect(kenji[0]!.user_id).not.toBe(userId(db, 'Hiro'));
  });

  it('go with the account that has them, held ones too', async () => {
    const {db, env} = setUp();
    const a = await signIn(env, 'g1', 'Kenji');
    const b = await signIn(env, 'g2', 'Taro');
    await rename(env, a, 'Hiro');
    db.sqlite.prepare('DELETE FROM users WHERE id = ?').run(userId(db, 'Hiro'));
    expect(names(db).map(n => n.name_key)).toEqual(['taro']);
    expect(await rename(env, b, 'Kenji')).toMatchObject({status: 200});
  });

  it('are looked up only while choosing one, and only so often', async () => {
    const {env, limited} = setUp();
    expect((await lookUp(env, null, 'Kenji')).status).toBe(401);
    const a = await signIn(env, 'g1');
    const {signup} = await viaGoogle(env, 'g2');
    limited.on = true;
    expect((await lookUp(env, a, 'Kenji')).status).toBe(429);
    expect((await lookUp(env, signup!, 'Kenji')).status).toBe(429);
    expect((await rename(env, a, 'Kenji')).status).toBe(429);
    expect((await signUp(env, signup!, 'Kenji')).status).toBe(429);
  });
});

describe('other paths', () => {
  it('are not the account routes’ to answer', async () => {
    const {env} = setUp();
    expect(await accountRoute(new Request(`${ORIGIN}/`), env)).toBe(null);
    expect(await accountRoute(new Request(`${ORIGIN}/relay`), env)).toBe(null);
    expect(
      (await accountRoute(new Request(`${ORIGIN}/api/nothing`), env))!.status,
    ).toBe(404);
  });
});
