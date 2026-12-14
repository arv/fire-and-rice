import {describe, expect, it, vi} from 'vitest';
import {
  GOOGLE_AUTH_URL,
  GOOGLE_TOKEN_URL,
  OAUTH_COOKIE,
  finishGoogle,
  safeReturn,
  startGoogle,
  identityOf,
} from './google.ts';
import {base64url} from './session.ts';

const ORIGIN = 'https://fireandrice.app';
const CLIENT = {clientId: 'client-123', clientSecret: 'shh'};
const NOW = Date.UTC(2026, 11, 13, 12);

/** An unsigned JWT with these claims: the shape Google's token endpoint
 * hands back, whose signature is not looked at. */
function idToken(claims: Record<string, unknown>): string {
  const part = (o: unknown): string =>
    base64url(new TextEncoder().encode(JSON.stringify(o)));
  return `${part({alg: 'RS256'})}.${part(claims)}.c2ln`;
}

const GOOD = {
  iss: 'https://accounts.google.com',
  aud: CLIENT.clientId,
  sub: '1234567890',
  exp: NOW / 1000 + 3600,
  email: 'never@stored.example',
  name: 'Never Stored',
  picture: 'https://lh3.googleusercontent.com/a/ACg8ocK=s96-c',
};

/** The first leg, as a browser would go through it: Google's address and
 * the cookie it set. */
async function start(returnTo = '/?mp=ABCD#multiplayer'): Promise<{
  to: URL;
  cookie: string;
}> {
  const res = await startGoogle(
    new Request(`${ORIGIN}/auth/google?return=${encodeURIComponent(returnTo)}`),
    CLIENT,
  );
  expect(res.status).toBe(302);
  const setCookie = res.headers.get('set-cookie')!;
  return {
    to: new URL(res.headers.get('location')!),
    cookie: setCookie.split(';')[0]!,
  };
}

function callback(
  cookie: string | null,
  query: Record<string, string>,
): Request {
  const url = `${ORIGIN}/auth/google/callback?${new URLSearchParams(query)}`;
  return new Request(url, cookie ? {headers: {cookie}} : {});
}

function google(body: unknown, status = 200): typeof fetch {
  return vi.fn(async () => Response.json(body, {status})) as typeof fetch;
}

describe('GET /auth/google', () => {
  it('sends the player to Google for openid and profile, with S256 PKCE', async () => {
    const {to, cookie} = await start();
    expect(`${to.origin}${to.pathname}`).toBe(GOOGLE_AUTH_URL);
    const q = to.searchParams;
    expect(q.get('client_id')).toBe(CLIENT.clientId);
    expect(q.get('redirect_uri')).toBe(`${ORIGIN}/auth/google/callback`);
    expect(q.get('response_type')).toBe('code');
    expect(q.get('scope')).toBe('openid profile');
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('state')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookie.startsWith(`${OAUTH_COOKIE}=`)).toBe(true);
    // The secret never goes to the browser.
    expect(to.href).not.toContain(CLIENT.clientSecret);
  });

  it('keeps the state and verifier in a short-lived host cookie', async () => {
    const res = await startGoogle(new Request(`${ORIGIN}/auth/google`), CLIENT);
    const set = res.headers.get('set-cookie')!;
    expect(set).toMatch(
      /^__Host-oauth=[^;]+; Max-Age=600; Path=\/; HttpOnly; Secure; SameSite=Lax$/,
    );
  });

  it('makes a new state each time', async () => {
    const a = await start();
    const b = await start();
    expect(a.to.searchParams.get('state')).not.toBe(
      b.to.searchParams.get('state'),
    );
  });
});

describe('safeReturn', () => {
  it('keeps a path on this site, query and fragment too', () => {
    expect(safeReturn('/?mp=AB#multiplayer')).toBe('/?mp=AB#multiplayer');
    expect(safeReturn('/')).toBe('/');
  });

  it('turns anything that could leave the site into the start screen', () => {
    for (const raw of [
      null,
      '',
      'https://evil.example/',
      '//evil.example/x',
      '/\\evil.example',
      '\\\\evil.example',
      'javascript:alert(1)',
      'relative',
      '/\t/evil.example',
      '/\n/evil.example',
    ])
      expect(safeReturn(raw)).toBe('/');
  });
});

describe('the return path', () => {
  it('is checked at the start and kept in the state cookie', async () => {
    const {to, cookie} = await start('//evil.example/');
    const done = await finishGoogle(
      callback(cookie, {state: to.searchParams.get('state')!, code: 'c0de'}),
      CLIENT,
      NOW,
      google({id_token: idToken(GOOD)}),
    );
    expect(done).toMatchObject({ok: true, returnTo: '/'});
  });

  it('is never read from the callback’s query or Referer', async () => {
    const {to, cookie} = await start('/#campaign');
    const url = `${ORIGIN}/auth/google/callback?${new URLSearchParams({
      state: to.searchParams.get('state')!,
      code: 'c0de',
      return: 'https://evil.example/',
      back: 'https://evil.example/',
    })}`;
    const done = await finishGoogle(
      new Request(url, {
        headers: {cookie, referer: 'https://evil.example/'},
      }),
      CLIENT,
      NOW,
      google({id_token: idToken(GOOD)}),
    );
    expect(done).toMatchObject({ok: true, returnTo: '/#campaign'});
  });
});

describe('GET /auth/google/callback', () => {
  it('trades the code with the verifier and the secret, and reads sub', async () => {
    const {to, cookie} = await start();
    const fetchFn = google({id_token: idToken(GOOD)});
    const done = await finishGoogle(
      callback(cookie, {state: to.searchParams.get('state')!, code: 'c0de'}),
      CLIENT,
      NOW,
      fetchFn,
    );
    // Of the profile, only the picture: the name and address are not read.
    expect(done).toEqual({
      ok: true,
      sub: GOOD.sub,
      picture: GOOD.picture,
      returnTo: '/?mp=ABCD#multiplayer',
    });
    const [url, init] = vi.mocked(fetchFn).mock.calls[0]!;
    expect(url).toBe(GOOGLE_TOKEN_URL);
    expect(init!.method).toBe('POST');
    const form = new URLSearchParams(init!.body as string);
    expect(form.get('grant_type')).toBe('authorization_code');
    expect(form.get('code')).toBe('c0de');
    expect(form.get('client_id')).toBe(CLIENT.clientId);
    expect(form.get('client_secret')).toBe(CLIENT.clientSecret);
    expect(form.get('redirect_uri')).toBe(`${ORIGIN}/auth/google/callback`);
    // The verifier is the one whose S256 the first leg sent to Google.
    const verifier = form.get('code_verifier')!;
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(verifier),
    );
    expect(base64url(new Uint8Array(digest))).toBe(
      to.searchParams.get('code_challenge'),
    );
  });

  it('refuses a state that is not the cookie’s, without asking Google', async () => {
    const {cookie} = await start();
    const fetchFn = google({id_token: idToken(GOOD)});
    const done = await finishGoogle(
      callback(cookie, {state: 'forged', code: 'c0de'}),
      CLIENT,
      NOW,
      fetchFn,
    );
    expect(done).toMatchObject({ok: false, error: 'state mismatch'});
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('refuses a callback with no sign-in under way (no cookie)', async () => {
    const {to} = await start();
    const fetchFn = google({id_token: idToken(GOOD)});
    const done = await finishGoogle(
      callback(null, {state: to.searchParams.get('state')!, code: 'c0de'}),
      CLIENT,
      NOW,
      fetchFn,
    );
    expect(done).toEqual({
      ok: false,
      error: 'no sign-in under way',
      returnTo: '/',
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('refuses another sign-in’s state (a cookie from a different start)', async () => {
    const a = await start();
    const b = await start();
    const done = await finishGoogle(
      callback(a.cookie, {state: b.to.searchParams.get('state')!, code: 'x'}),
      CLIENT,
      NOW,
      google({id_token: idToken(GOOD)}),
    );
    expect(done).toMatchObject({ok: false, error: 'state mismatch'});
  });

  it('gives up when the player said no at Google', async () => {
    const {to, cookie} = await start();
    const done = await finishGoogle(
      callback(cookie, {
        state: to.searchParams.get('state')!,
        error: 'access_denied',
      }),
      CLIENT,
      NOW,
      google({}),
    );
    expect(done).toMatchObject({ok: false, error: 'google said access_denied'});
  });

  it('gives up when the token endpoint refuses the code', async () => {
    const {to, cookie} = await start();
    const done = await finishGoogle(
      callback(cookie, {state: to.searchParams.get('state')!, code: 'old'}),
      CLIENT,
      NOW,
      google({error: 'invalid_grant'}, 400),
    );
    expect(done).toMatchObject({ok: false, error: 'token endpoint said 400'});
  });

  it.each([null, [], 'id_token', 42, {}, {id_token: 7}])(
    'gives up when the token endpoint answers %j',
    async body => {
      const {to, cookie} = await start();
      const done = await finishGoogle(
        callback(cookie, {state: to.searchParams.get('state')!, code: 'c0de'}),
        CLIENT,
        NOW,
        google(body),
      );
      expect(done).toMatchObject({ok: false, error: 'no id token'});
    },
  );

  it.each([
    ['a wrong issuer', {iss: 'https://evil.example'}, 'another issuer'],
    ['a wrong audience', {aud: 'someone-else'}, 'another client'],
    ['an expired token', {exp: NOW / 1000}, 'expired'],
    ['no subject', {sub: ''}, 'names nobody'],
  ])('refuses an id token with %s', async (_, change, error) => {
    const {to, cookie} = await start();
    const done = await finishGoogle(
      callback(cookie, {state: to.searchParams.get('state')!, code: 'c0de'}),
      CLIENT,
      NOW,
      google({id_token: idToken({...GOOD, ...change})}),
    );
    expect(done).toMatchObject({ok: false});
    expect((done as {error: string}).error).toContain(error);
  });
});

describe('identityOf', () => {
  const ID = {sub: GOOD.sub, picture: GOOD.picture};

  it('takes both spellings of Google’s issuer', () => {
    expect(identityOf(idToken(GOOD), CLIENT.clientId, NOW)).toEqual(ID);
    expect(
      identityOf(
        idToken({...GOOD, iss: 'accounts.google.com'}),
        CLIENT.clientId,
        NOW,
      ),
    ).toEqual(ID);
  });

  it('reads no picture where there is none to read', () => {
    for (const picture of [undefined, '', 42, null])
      expect(
        identityOf(idToken({...GOOD, picture}), CLIENT.clientId, NOW),
      ).toEqual({sub: GOOD.sub});
  });

  it('refuses an audience list, a missing expiry and garbage', () => {
    expect(
      identityOf(
        idToken({...GOOD, aud: [CLIENT.clientId]}),
        CLIENT.clientId,
        NOW,
      ),
    ).toEqual({error: 'id token for another client'});
    expect(
      identityOf(idToken({...GOOD, exp: undefined}), CLIENT.clientId, NOW),
    ).toEqual({error: 'id token expired'});
    expect(identityOf('not-a-jwt', CLIENT.clientId, NOW)).toEqual({
      error: 'unreadable id token',
    });
  });
});
