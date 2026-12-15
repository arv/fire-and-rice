import {describe, expect, it} from 'vitest';
import {
  MISSION_KEYS,
  SETTING_KEYS,
  SETTING_MAX_BYTES,
  type CampaignBody,
  type SettingsBody,
} from '../../src/protocol/sync.ts';
import {LESSON_DEFS, MISSION_DEFS} from '../../src/sim/defs/missions.ts';
import {accountRoute, type AccountEnv} from './accountRoutes.ts';
import {SESSION_COOKIE, createSession} from './session.ts';
import {TestD1} from './testD1.ts';
import {TestR2} from './testR2.ts';

const ORIGIN = 'https://fireandrice.app';
const T0 = Date.UTC(2026, 11, 14, 12);
const VIEW = SETTING_KEYS.view;

/** A database with two players, each signed in: their ids and cookies. */
async function setUp(): Promise<{
  db: TestD1;
  env: AccountEnv;
  kenji: {id: string; cookie: string};
  aiko: {id: string; cookie: string};
}> {
  const db = new TestD1();
  const env: AccountEnv = {
    DB: db.d1,
    GOOGLE_CLIENT_ID: 'client',
    NAME_LIMIT: {limit: async () => ({success: true})},
    FILES: new TestR2().bucket,
    UPLOAD_LIMIT: {limit: async () => ({success: true})},
  };
  const player = async (id: string) => {
    db.sqlite
      .prepare(
        'INSERT INTO users (id, created_at, display_name) VALUES (?, ?, ?)',
      )
      .run(id, T0, id);
    const token = await createSession(db.d1, id, T0);
    return {id, cookie: `${SESSION_COOKIE}=${token}`};
  };
  return {db, env, kenji: await player('k1'), aiko: await player('a1')};
}

interface Ask {
  method?: string;
  as?: {id: string; cookie: string} | {cookie: string};
  account?: string | null;
  body?: BodyInit;
  origin?: string | null;
}

/** One request to the routes, at `now`. */
async function ask(
  env: AccountEnv,
  path: string,
  {method = 'GET', as, account, body, origin = ORIGIN}: Ask,
  now = T0,
): Promise<Response> {
  const headers = new Headers();
  if (as) headers.set('cookie', as.cookie);
  const named = account === undefined && as && 'id' in as ? as.id : account;
  if (named !== null && named !== undefined) headers.set('x-account', named);
  if (origin !== null) headers.set('origin', origin);
  const res = await accountRoute(
    new Request(`${ORIGIN}${path}`, {method, headers, body: body ?? null}),
    env,
    {now},
  );
  if (!res) throw new Error(`${path} is no route`);
  return res;
}

function rows(db: TestD1, table: string): unknown[] {
  return db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all();
}

describe('the lists the routes are bounded by', () => {
  it('names every mission the campaign defines, and nothing else', () => {
    expect([...MISSION_KEYS].sort()).toEqual(
      MISSION_DEFS.map(d => d.key).sort(),
    );
    // The lessons are missions too: a list taken from one campaign alone
    // would refuse the other's progress.
    expect(MISSION_KEYS).toEqual(
      expect.arrayContaining(LESSON_DEFS.map(d => d.key)),
    );
  });
});

describe('who may sync', () => {
  const routes: [string, string, BodyInit?][] = [
    ['GET', '/api/settings'],
    ['PUT', `/api/settings/${VIEW}`, '{}'],
    ['GET', '/api/campaign'],
    ['PUT', '/api/campaign/valley'],
    // Off the lists: who asks is settled before what is asked for.
    ['PUT', '/api/settings/serf-secret', '{}'],
    ['PUT', '/api/campaign/unknown'],
  ];

  it.each(routes)(
    'refuses %s %s without a session',
    async (method, path, body) => {
      const {db, env} = await setUp();
      const res = await ask(env, path, {
        method,
        account: 'k1',
        ...(body ? {body} : {}),
      });
      expect(res.status).toBe(401);
      expect(rows(db, 'settings')).toEqual([]);
      expect(rows(db, 'campaign')).toEqual([]);
    },
  );

  it.each(routes)(
    'refuses %s %s from another account’s store, or one unnamed (409)',
    async (method, path, body) => {
      const {db, env, kenji, aiko} = await setUp();
      for (const account of [aiko.id, null, '']) {
        const res = await ask(env, path, {
          method,
          as: kenji,
          account,
          ...(body ? {body} : {}),
        });
        expect(res.status).toBe(409);
      }
      expect(rows(db, 'settings')).toEqual([]);
      expect(rows(db, 'campaign')).toEqual([]);
    },
  );

  it('refuses a write from another site before anything is read', async () => {
    const {db, env, kenji} = await setUp();
    for (const origin of [null, 'https://evil.example']) {
      const res = await ask(env, `/api/settings/${VIEW}`, {
        method: 'PUT',
        as: kenji,
        body: '{}',
        origin,
      });
      expect(res.status).toBe(403);
    }
    expect(rows(db, 'settings')).toEqual([]);
  });

  it('answers only the asker’s own rows', async () => {
    const {env, kenji, aiko} = await setUp();
    await ask(env, `/api/settings/${VIEW}`, {
      method: 'PUT',
      as: aiko,
      body: '{"a":1}',
    });
    await ask(env, '/api/campaign/iron', {method: 'PUT', as: aiko});
    const settings = (await (
      await ask(env, '/api/settings', {as: kenji})
    ).json()) as SettingsBody;
    const campaign = (await (
      await ask(env, '/api/campaign', {as: kenji})
    ).json()) as CampaignBody;
    expect(settings).toEqual({settings: []});
    expect(campaign).toEqual({missions: []});
  });
});

describe('bounds', () => {
  it('refuses a key off the list, a value past 4 KB and one not JSON', async () => {
    const {db, env, kenji} = await setUp();
    const put = (key: string, body: BodyInit) =>
      ask(env, `/api/settings/${encodeURIComponent(key)}`, {
        method: 'PUT',
        as: kenji,
        body,
      });
    expect((await put('serf-secret', '{}')).status).toBe(404);
    expect((await put('active-account', '"x"')).status).toBe(404);
    expect((await put(`u:k1:${VIEW}`, '{}')).status).toBe(404);
    const big = JSON.stringify({pad: 'x'.repeat(SETTING_MAX_BYTES)});
    expect((await put(VIEW, big)).status).toBe(413);
    // Counted in bytes, not characters.
    const wide = JSON.stringify('語'.repeat(SETTING_MAX_BYTES / 3));
    expect(wide.length).toBeLessThan(SETTING_MAX_BYTES);
    expect((await put(VIEW, wide)).status).toBe(413);
    expect((await put(VIEW, '{not json')).status).toBe(400);
    expect((await put(VIEW, '')).status).toBe(400);
    expect((await put(VIEW, new Uint8Array([0x22, 0xff, 0x22]))).status).toBe(
      400,
    );
    expect(rows(db, 'settings')).toEqual([]);
  });

  it('refuses a declared length past 4 KB before reading the body', async () => {
    const {db, env, kenji} = await setUp();
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>(
      {
        pull(c) {
          pulled++;
          c.enqueue(new TextEncoder().encode('{}'));
          c.close();
        },
      },
      // Nothing is pulled until the body is read.
      {highWaterMark: 0},
    );
    const res = await accountRoute(
      new Request(`${ORIGIN}/api/settings/${VIEW}`, {
        method: 'PUT',
        headers: {
          'cookie': kenji.cookie,
          'x-account': kenji.id,
          'origin': ORIGIN,
          'content-length': String(SETTING_MAX_BYTES + 1),
        },
        body,
        duplex: 'half',
      } as RequestInit),
      env,
      {now: T0},
    );
    expect(res?.status).toBe(413);
    expect(pulled).toBe(0);
    expect(rows(db, 'settings')).toEqual([]);
  });

  it('takes a value of exactly 4 KB', async () => {
    const {env, kenji} = await setUp();
    const exact = JSON.stringify('x'.repeat(SETTING_MAX_BYTES - 2));
    expect(new TextEncoder().encode(exact).byteLength).toBe(SETTING_MAX_BYTES);
    const res = await ask(env, `/api/settings/${VIEW}`, {
      method: 'PUT',
      as: kenji,
      body: exact,
    });
    expect(res.status).toBe(204);
  });

  it('refuses a mission the campaign does not define', async () => {
    const {db, env, kenji} = await setUp();
    for (const mission of [
      'crow',
      'lessons',
      'VALLEY',
      '%E0%A4%A',
      'x'.repeat(300),
    ]) {
      const res = await ask(env, `/api/campaign/${mission}`, {
        method: 'PUT',
        as: kenji,
      });
      expect(res.status).toBe(404);
    }
    expect(rows(db, 'campaign')).toEqual([]);
  });

  it('takes every mission the campaign defines', async () => {
    const {env, kenji} = await setUp();
    for (const mission of MISSION_KEYS) {
      const res = await ask(env, `/api/campaign/${mission}`, {
        method: 'PUT',
        as: kenji,
      });
      expect(res.status).toBe(204);
    }
    const body = (await (
      await ask(env, '/api/campaign', {as: kenji})
    ).json()) as CampaignBody;
    expect(body.missions.map(m => m.mission).sort()).toEqual(
      [...MISSION_KEYS].sort(),
    );
  });
});

describe('settings', () => {
  it('keeps the last write, stamped by the server’s clock', async () => {
    const {env, kenji} = await setUp();
    const put = (value: unknown, now: number) =>
      ask(
        env,
        `/api/settings/${VIEW}`,
        {method: 'PUT', as: kenji, body: JSON.stringify(value)},
        now,
      );
    expect((await put({look: 'float'}, T0 + 10)).status).toBe(204);
    expect((await put({look: 'print'}, T0 + 20)).status).toBe(204);
    await ask(
      env,
      `/api/settings/${SETTING_KEYS.audio}`,
      {method: 'PUT', as: kenji, body: '{"volume":0.2}'},
      T0 + 30,
    );
    const res = await ask(env, '/api/settings', {as: kenji}, T0 + 40);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      settings: [
        {key: SETTING_KEYS.audio, value: '{"volume":0.2}', updatedAt: T0 + 30},
        {key: VIEW, value: '{"look":"print"}', updatedAt: T0 + 20},
      ],
    } satisfies SettingsBody);
  });

  it('keeps the latest arrival where an earlier one commits after it', async () => {
    const {db, env, kenji} = await setUp();
    const put = (value: unknown, now: number) =>
      ask(
        env,
        `/api/settings/${VIEW}`,
        {method: 'PUT', as: kenji, body: JSON.stringify(value)},
        now,
      );
    // B arrived at T0 + 20 and committed first; A, which arrived at
    // T0 + 10, was slow reading its body and commits last.
    expect((await put({look: 'print'}, T0 + 20)).status).toBe(204);
    expect((await put({look: 'float'}, T0 + 10)).status).toBe(204);
    // One arriving at the same moment still lands.
    const body = (await (
      await ask(env, '/api/settings', {as: kenji}, T0 + 30)
    ).json()) as SettingsBody;
    expect(body.settings).toEqual([
      {key: VIEW, value: '{"look":"print"}', updatedAt: T0 + 20},
    ]);
    expect((await put({look: 'float'}, T0 + 20)).status).toBe(204);
    expect(rows(db, 'settings')).toMatchObject([
      {value: '{"look":"float"}', updated_at: T0 + 20},
    ]);
  });

  it('lets a later arrival win whatever the device thinks the time is', async () => {
    const {env, kenji} = await setUp();
    // The routes take no time from the request: a date header from a
    // device whose clock is a year ahead changes nothing.
    const put = (value: string, now: number) =>
      accountRoute(
        new Request(`${ORIGIN}/api/settings/${VIEW}`, {
          method: 'PUT',
          headers: {
            'cookie': kenji.cookie,
            'x-account': kenji.id,
            'origin': ORIGIN,
            'date': new Date(T0 + 365 * 86_400_000).toUTCString(),
          },
          body: value,
        }),
        env,
        {now},
      );
    await put('"first"', T0 + 1);
    await put('"second"', T0 + 2);
    const body = (await (
      await ask(env, '/api/settings', {as: kenji})
    ).json()) as SettingsBody;
    expect(body.settings).toEqual([
      {key: VIEW, value: '"second"', updatedAt: T0 + 2},
    ]);
  });
});

describe('campaign progress', () => {
  it('is the union of every device’s, each mission kept from its first win', async () => {
    const {env, kenji} = await setUp();
    const won = (mission: string, now: number) =>
      ask(env, `/api/campaign/${mission}`, {method: 'PUT', as: kenji}, now);
    // One device wins valley and lean, another lean and crow-raid.
    await won('valley', T0 + 1);
    await won('lean', T0 + 2);
    await won('lean', T0 + 3);
    await won('crow-raid', T0 + 4);
    const body = (await (
      await ask(env, '/api/campaign', {as: kenji})
    ).json()) as CampaignBody;
    expect(body).toEqual({
      missions: [
        {mission: 'crow-raid', doneAt: T0 + 4},
        {mission: 'lean', doneAt: T0 + 2},
        {mission: 'valley', doneAt: T0 + 1},
      ],
    } satisfies CampaignBody);
  });

  it('goes with the account', async () => {
    const {db, env, kenji} = await setUp();
    await ask(env, '/api/campaign/valley', {method: 'PUT', as: kenji});
    await ask(env, `/api/settings/${VIEW}`, {
      method: 'PUT',
      as: kenji,
      body: '{}',
    });
    db.sqlite.exec('PRAGMA foreign_keys = ON');
    db.sqlite.prepare('DELETE FROM users WHERE id = ?').run(kenji.id);
    expect(rows(db, 'campaign')).toEqual([]);
    expect(rows(db, 'settings')).toEqual([]);
  });
});

describe('routes it is not', () => {
  it('leaves other methods and paths to the 404', async () => {
    const {env, kenji} = await setUp();
    for (const [method, path] of [
      ['DELETE', `/api/settings/${VIEW}`],
      ['PUT', '/api/settings'],
      ['GET', `/api/settings/${VIEW}`],
      ['POST', '/api/campaign/valley'],
      ['GET', '/api/campaign/valley/x'],
    ] as const) {
      const res = await ask(env, path, {method, as: kenji});
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({error: 'no such route'});
    }
  });
});
