import {createHash} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {
  FILE_MAX_BYTES,
  FILE_PAGE,
  FILE_ROW_LIMIT,
  QUOTA_BYTES,
  fileKey,
  type FileAnswerBody,
  type FilesBody,
} from '../../src/protocol/files.ts';
import {accountRoute, type AccountEnv} from './accountRoutes.ts';
import {
  ABANDONED_MS,
  ORPHAN_MS,
  TOMBSTONE_MS,
  cleanFiles,
} from './fileCleanup.ts';
import {SESSION_COOKIE, createSession} from './session.ts';
import {TestD1} from './testD1.ts';
import {TestR2} from './testR2.ts';

const ORIGIN = 'https://fireandrice.app';
const T0 = Date.UTC(2026, 11, 14, 12);
// Account ids pick the cleanup's slice by their first digit.
const KENJI = 'a0000000-0000-4000-8000-000000000001';
const AIKO = 'b0000000-0000-4000-8000-000000000002';
const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const ID3 = '33333333-3333-4333-8333-333333333333';

interface Player {
  id: string;
  cookie: string;
}

async function setUp(): Promise<{
  db: TestD1;
  r2: TestR2;
  env: AccountEnv;
  kenji: Player;
  aiko: Player;
  uploads: {limited: boolean};
}> {
  const db = new TestD1();
  const r2 = new TestR2();
  const uploads = {limited: false};
  const env: AccountEnv = {
    DB: db.d1,
    GOOGLE_CLIENT_ID: 'client',
    NAME_LIMIT: {limit: async () => ({success: true})},
    FILES: r2.bucket,
    UPLOAD_LIMIT: {limit: async () => ({success: !uploads.limited})},
  };
  const player = async (id: string): Promise<Player> => {
    db.sqlite
      .prepare(
        'INSERT INTO users (id, created_at, display_name) VALUES (?, ?, ?)',
      )
      .run(id, T0, id.slice(0, 8));
    const token = await createSession(db.d1, id, T0);
    return {id, cookie: `${SESSION_COOKIE}=${token}`};
  };
  return {
    db,
    r2,
    env,
    kenji: await player(KENJI),
    aiko: await player(AIKO),
    uploads,
  };
}

interface Ask {
  method?: string;
  as?: Player | null;
  account?: string | null;
  headers?: Record<string, string>;
  body?: BodyInit | null;
}

async function ask(
  env: AccountEnv,
  path: string,
  {method = 'GET', as, account, headers = {}, body = null}: Ask = {},
  now = T0,
): Promise<Response> {
  const h = new Headers(headers);
  h.set('origin', ORIGIN);
  if (as) h.set('cookie', as.cookie);
  const named = account === undefined ? as?.id : account;
  if (named) h.set('x-account', named);
  const res = await accountRoute(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: h,
      body,
      ...(body ? {duplex: 'half'} : {}),
    } as RequestInit),
    env,
    {now},
  );
  if (!res) throw new Error(`${path} is no route`);
  return res;
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function bytes(n: number, seed = 1): Uint8Array {
  return Uint8Array.from({length: n}, (_, i) => (i * 31 + seed) & 0xff);
}

interface Upload {
  bytes?: Uint8Array;
  /** What the headers declare, where it differs from the bytes. */
  size?: string;
  hash?: string;
  codec?: string;
  name?: string;
  meta?: string;
  body?: BodyInit | null;
  kind?: string;
}

function upload(
  env: AccountEnv,
  as: Player,
  id: string,
  u: Upload = {},
  now = T0,
): Promise<Response> {
  const b = u.bytes ?? bytes(100);
  const headers: Record<string, string> = {
    'x-file-size': u.size ?? String(b.byteLength),
    'x-file-hash': u.hash ?? sha256(b),
    'x-file-codec': u.codec ?? 'zstd',
    'x-file-name': u.name ?? encodeURIComponent('2026-12-14 12.00.00'),
  };
  if (u.meta !== undefined) headers['x-file-meta'] = u.meta;
  return ask(
    env,
    `/api/files/${u.kind ?? 'save'}/${id}`,
    {method: 'PUT', as, headers, body: u.body === undefined ? b : u.body},
    now,
  );
}

async function answer(res: Response): Promise<FileAnswerBody> {
  return (await res.json()) as FileAnswerBody;
}

async function listing(
  env: AccountEnv,
  as: Player,
  since = 0,
  now = T0,
): Promise<FilesBody> {
  const res = await ask(env, `/api/files?since=${since}`, {as}, now);
  expect(res.status).toBe(200);
  return (await res.json()) as FilesBody;
}

function user(db: TestD1, id: string) {
  return db.sqlite
    .prepare(
      'SELECT used_bytes AS used, file_seq AS seq, purged_seq AS purged FROM users WHERE id = ?',
    )
    .get(id) as {used: number; seq: number; purged: number};
}

function fileRows(db: TestD1) {
  return db.sqlite
    .prepare(
      'SELECT user_id, kind, id, state, size, seq FROM files ORDER BY seq',
    )
    .all() as {
    user_id: string;
    id: string;
    state: string;
    size: number;
    seq: number;
  }[];
}

describe('who may use the file routes', () => {
  const routes: [string, string][] = [
    ['GET', '/api/files'],
    ['GET', `/api/files/save/${ID1}`],
    ['PUT', `/api/files/save/${ID1}`],
    ['DELETE', `/api/files/save/${ID1}`],
  ];

  it.each(routes)(
    'refuses %s %s without a session (401)',
    async (method, path) => {
      const {db, r2, env} = await setUp();
      const b = bytes(10);
      const res = await ask(env, path, {
        method,
        account: KENJI,
        headers: {
          'x-file-size': '10',
          'x-file-hash': sha256(b),
          'x-file-codec': 'zstd',
          'x-file-name': 'a',
        },
        body: method === 'PUT' ? b : null,
      });
      expect(res.status).toBe(401);
      expect(fileRows(db)).toEqual([]);
      expect(r2.objects.size).toBe(0);
    },
  );

  it.each(routes)(
    'refuses %s %s from another account’s store, or one unnamed (409)',
    async (method, path) => {
      const {db, r2, env, kenji} = await setUp();
      for (const account of [AIKO, null]) {
        const b = bytes(10);
        const res = await ask(env, path, {
          method,
          as: kenji,
          account,
          headers: {
            'x-file-size': '10',
            'x-file-hash': sha256(b),
            'x-file-codec': 'zstd',
            'x-file-name': 'a',
          },
          body: method === 'PUT' ? b : null,
        });
        expect(res.status).toBe(409);
      }
      expect(fileRows(db)).toEqual([]);
      expect(r2.objects.size).toBe(0);
    },
  );

  it('keeps each account to its own files', async () => {
    const {env, kenji, aiko} = await setUp();
    expect((await upload(env, kenji, ID1)).status).toBe(201);
    // Aiko can neither see, read nor delete Kenji's file.
    expect((await listing(env, aiko)).rows).toEqual([]);
    expect((await ask(env, `/api/files/save/${ID1}`, {as: aiko})).status).toBe(
      404,
    );
    expect(
      (await ask(env, `/api/files/save/${ID1}`, {method: 'DELETE', as: aiko}))
        .status,
    ).toBe(404);
    // And her upload of the same id is her own file.
    expect((await upload(env, aiko, ID1, {bytes: bytes(7)})).status).toBe(201);
    const k = await ask(env, `/api/files/save/${ID1}`, {as: kenji});
    expect(new Uint8Array(await k.arrayBuffer())).toEqual(bytes(100));
  });
});

describe('the request checks', () => {
  it.each([
    ['a kind that is none', `/api/files/map/${ID1}`],
    ['an id that is no UUID', '/api/files/save/not-an-id'],
    [
      'an upper-case id',
      '/api/files/save/AAAAAAAA-1111-4111-8111-111111111111',
    ],
  ])('answers %s with 404, before anything is read', async (_, path) => {
    const {db, env, kenji} = await setUp();
    for (const method of ['GET', 'PUT', 'DELETE']) {
      // Without a session too: the check needs nothing stored.
      for (const as of [kenji, null]) {
        const res = await ask(env, path, {method, as});
        expect(res.status).toBe(404);
      }
    }
    expect(fileRows(db)).toEqual([]);
  });

  it.each([
    ['no size', {size: ''}],
    ['a size of 0', {size: '0', bytes: new Uint8Array()}],
    ['a size that is not whole', {size: '10.5'}],
    ['a size past the most a file may be', {size: String(FILE_MAX_BYTES + 1)}],
    ['a short hash', {hash: 'ab'}],
    ['an upper-case hash', {hash: 'A'.repeat(64)}],
    ['an unknown codec', {codec: 'gzip'}],
    ['a name with a slash', {name: 'a%2Fb'}],
    ['a name that does not decode', {name: '%E0%A4%A'}],
    ['a head past 512 bytes', {meta: 'x'.repeat(513)}],
  ] as [string, Upload][])('refuses an upload with %s (400)', async (_, u) => {
    const {db, r2, env, kenji} = await setUp();
    const res = await upload(env, kenji, ID1, u);
    expect(res.status).toBe(400);
    expect(fileRows(db)).toEqual([]);
    expect(r2.objects.size).toBe(0);
    expect(user(db, KENJI).used).toBe(0);
  });

  it('refuses since that is not a change number (400)', async () => {
    const {env, kenji} = await setUp();
    for (const since of ['-1', 'x', '1e3'])
      expect(
        (await ask(env, `/api/files?since=${since}`, {as: kenji})).status,
      ).toBe(400);
  });

  it('limits uploads per account (429)', async () => {
    const {db, env, kenji, uploads} = await setUp();
    uploads.limited = true;
    expect((await upload(env, kenji, ID1)).status).toBe(429);
    expect(fileRows(db)).toEqual([]);
  });
});

describe('an upload', () => {
  it('stores the bytes, counts them on the quota and lists the file', async () => {
    const {db, r2, env, kenji} = await setUp();
    const b = bytes(1234);
    const meta = encodeURIComponent('{"world":7}');
    const res = await upload(env, kenji, ID1, {bytes: b, meta});
    expect(res.status).toBe(201);
    expect(await answer(res)).toEqual({status: 'stored'});
    expect(r2.objects.get(fileKey(KENJI, 'save', ID1))?.bytes).toEqual(b);
    expect(user(db, KENJI).used).toBe(1234);
    expect((await listing(env, kenji)).rows).toEqual([
      {
        kind: 'save',
        id: ID1,
        state: 'ready',
        seq: 2,
        name: '2026-12-14 12.00.00',
        hash: sha256(b),
        size: 1234,
        codec: 'zstd',
        meta: '{"world":7}',
      },
    ]);
    const got = await ask(env, `/api/files/save/${ID1}`, {as: kenji});
    expect(got.status).toBe(200);
    expect(got.headers.get('x-file-hash')).toBe(sha256(b));
    expect(got.headers.get('x-file-codec')).toBe('zstd');
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(b);
  });

  it('sends a renewed session cookie with a download too', async () => {
    const {env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    // A day and more on, a request renews the session.
    const got = await ask(
      env,
      `/api/files/save/${ID1}`,
      {as: kenji},
      T0 + 25 * 60 * 60_000,
    );
    expect(got.status).toBe(200);
    expect(got.headers.get('set-cookie')).toContain(SESSION_COOKIE);
    expect(got.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['bytes that are not the declared ones', {hash: sha256(bytes(100, 9))}],
    ['fewer bytes than declared', {size: '101'}],
    ['more bytes than declared', {size: '99'}],
  ] as [string, Upload][])(
    'keeps nothing of %s, and gives the room back',
    async (_, u) => {
      const {db, r2, env, kenji} = await setUp();
      const res = await upload(env, kenji, ID1, u);
      expect(res.status).toBe(422);
      expect(await answer(res)).toEqual({status: 'mismatch'});
      expect(r2.objects.size).toBe(0);
      expect(fileRows(db)).toEqual([]);
      expect(user(db, KENJI).used).toBe(0);
      // The id is free again: the next try may store it.
      expect((await upload(env, kenji, ID1)).status).toBe(201);
    },
  );

  it('reserves its room before a byte arrives', async () => {
    const {db, r2, env, kenji} = await setUp();
    let during: {used: number; state: string} | undefined;
    r2.onPut = () => {
      during = {used: user(db, KENJI).used, state: fileRows(db)[0]!.state};
    };
    await upload(env, kenji, ID1);
    expect(during).toEqual({used: 100, state: 'uploading'});
  });

  it('answers "already have it" for the same bytes again, and stores nothing twice', async () => {
    const {db, env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    const res = await upload(env, kenji, ID1);
    expect(res.status).toBe(200);
    expect(await answer(res)).toEqual({status: 'have'});
    expect(user(db, KENJI).used).toBe(100);
    expect(user(db, KENJI).seq).toBe(2);
  });

  it('answers "conflict" for other bytes under an id already stored', async () => {
    const {db, env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    for (const other of [{bytes: bytes(100, 5)}, {bytes: bytes(101)}]) {
      const res = await upload(env, kenji, ID1, other);
      expect(res.status).toBe(412);
      expect(await answer(res)).toEqual({status: 'conflict'});
    }
    expect(user(db, KENJI).used).toBe(100);
  });

  it('answers "busy" while another upload of the id streams', async () => {
    const {env, kenji} = await setUp();
    let second: Response | undefined;
    // The first upload's row is there, uploading, as the second arrives.
    const first = upload(env, kenji, ID1, {
      body: new ReadableStream(
        {
          async pull(c) {
            second = await upload(env, kenji, ID1);
            c.enqueue(bytes(100));
            c.close();
          },
        },
        {highWaterMark: 0},
      ),
    });
    expect((await first).status).toBe(201);
    expect(second?.status).toBe(423);
    expect(await answer(second!)).toEqual({status: 'busy'});
  });

  it('refuses one that would pass the quota, and says how full it is (507)', async () => {
    const {db, r2, env, kenji} = await setUp();
    db.sqlite
      .prepare('UPDATE users SET used_bytes = ? WHERE id = ?')
      .run(QUOTA_BYTES - 99, KENJI);
    const res = await upload(env, kenji, ID1);
    expect(res.status).toBe(507);
    expect(await answer(res)).toEqual({
      status: 'full',
      used: QUOTA_BYTES - 99,
      quota: QUOTA_BYTES,
    });
    expect(fileRows(db)).toEqual([]);
    expect(r2.objects.size).toBe(0);
    expect(user(db, KENJI)).toMatchObject({used: QUOTA_BYTES - 99, seq: 0});
    // Exactly to the quota fits.
    expect((await upload(env, kenji, ID1, {bytes: bytes(99)})).status).toBe(
      201,
    );
    expect(user(db, KENJI).used).toBe(QUOTA_BYTES);
  });

  it('refuses a file past the most rows of its kind, tombstones counted (507)', async () => {
    const {db, env, kenji} = await setUp();
    const insert = db.sqlite.prepare(
      `INSERT INTO files (user_id, kind, id, hash, name, size, codec, state, seq, created_at)
       VALUES (?, 'save', ?, ?, 'n', 1, 'zstd', 'deleted', 0, 0)`,
    );
    for (let i = 0; i < FILE_ROW_LIMIT; i++)
      insert.run(
        KENJI,
        `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        '0'.repeat(64),
      );
    const res = await upload(env, kenji, ID1);
    expect(res.status).toBe(507);
    expect(await answer(res)).toEqual({status: 'too-many'});
    // The other kind has its own count.
    expect((await upload(env, kenji, ID1, {kind: 'replay'})).status).toBe(201);
  });
});

describe('a delete', () => {
  it('tombstones the file, deletes its bytes and gives its room back', async () => {
    const {db, r2, env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    const res = await ask(env, `/api/files/save/${ID1}`, {
      method: 'DELETE',
      as: kenji,
    });
    expect(res.status).toBe(204);
    expect(r2.objects.size).toBe(0);
    expect(user(db, KENJI).used).toBe(0);
    expect(fileRows(db)).toMatchObject([{id: ID1, state: 'deleted'}]);
    // Two changes after the upload's two: deleting, then deleted.
    expect((await listing(env, kenji, 2)).rows).toEqual([
      {kind: 'save', id: ID1, state: 'deleted', seq: 4},
    ]);
    expect((await ask(env, `/api/files/save/${ID1}`, {as: kenji})).status).toBe(
      404,
    );
    // Again: nothing more to do.
    expect(
      (
        await ask(env, `/api/files/save/${ID1}`, {
          method: 'DELETE',
          as: kenji,
        })
      ).status,
    ).toBe(204);
    expect(user(db, KENJI)).toMatchObject({used: 0, seq: 4});
  });

  it('keeps a deleted id deleted: an upload of it is refused (410)', async () => {
    const {db, env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    await ask(env, `/api/files/save/${ID1}`, {method: 'DELETE', as: kenji});
    const res = await upload(env, kenji, ID1);
    expect(res.status).toBe(410);
    expect(await answer(res)).toEqual({status: 'deleted'});
    expect(user(db, KENJI).used).toBe(0);
  });

  it('where R2 fails, leaves a tombstone, holds the room and finishes later', async () => {
    const {db, r2, env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    r2.failDeletes = true;
    const res = await ask(env, `/api/files/save/${ID1}`, {
      method: 'DELETE',
      as: kenji,
    });
    expect(res.status).toBe(503);
    expect(fileRows(db)).toMatchObject([{state: 'deleting'}]);
    // Other devices see the tombstone at once; the bytes still count.
    expect((await listing(env, kenji)).rows).toMatchObject([
      {id: ID1, state: 'deleted'},
    ]);
    expect(user(db, KENJI).used).toBe(100);
    expect((await upload(env, kenji, ID1)).status).toBe(410);
    expect((await ask(env, `/api/files/save/${ID1}`, {as: kenji})).status).toBe(
      404,
    );
    r2.failDeletes = false;
    // A second delete finishes it.
    expect(
      (
        await ask(env, `/api/files/save/${ID1}`, {
          method: 'DELETE',
          as: kenji,
        })
      ).status,
    ).toBe(204);
    expect(fileRows(db)).toMatchObject([{state: 'deleted'}]);
    expect(user(db, KENJI).used).toBe(0);
    expect(r2.objects.size).toBe(0);
  });

  it('refuses one while the file is still uploading (423)', async () => {
    const {db, env, kenji} = await setUp();
    let during: Response | undefined;
    await upload(env, kenji, ID1, {
      body: new ReadableStream(
        {
          async pull(c) {
            during = await ask(env, `/api/files/save/${ID1}`, {
              method: 'DELETE',
              as: kenji,
            });
            c.enqueue(bytes(100));
            c.close();
          },
        },
        {highWaterMark: 0},
      ),
    });
    expect(during?.status).toBe(423);
    expect(fileRows(db)).toMatchObject([{state: 'ready'}]);
  });

  it('answers 404 for a file there never was', async () => {
    const {env, kenji} = await setUp();
    expect(
      (
        await ask(env, `/api/files/save/${ID1}`, {
          method: 'DELETE',
          as: kenji,
        })
      ).status,
    ).toBe(404);
  });
});

describe('the listing', () => {
  it('pages by change number, never lists an upload under way, and misses nothing', async () => {
    const {env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    let mid: FilesBody | undefined;
    await upload(env, kenji, ID2, {
      body: new ReadableStream(
        {
          async pull(c) {
            // ID2 is uploading now; ID3 comes after it.
            await upload(env, kenji, ID3);
            mid = await listing(env, kenji, 0);
            c.enqueue(bytes(100));
            c.close();
          },
        },
        {highWaterMark: 0},
      ),
    });
    expect(mid!.rows.map(r => r.id)).toEqual([ID1, ID3]);
    expect(mid!.seq).toBe(5);
    // From where that listing stopped, the finished upload still shows.
    const next = await listing(env, kenji, mid!.seq);
    expect(next.rows.map(r => [r.id, r.seq])).toEqual([[ID2, 6]]);
    expect(next.more).toBe(false);
    expect((await listing(env, kenji, next.seq)).rows).toEqual([]);
    expect((await listing(env, kenji, next.seq)).seq).toBe(next.seq);
  });

  it(`answers at most ${FILE_PAGE} rows a page`, async () => {
    const {db, env, kenji} = await setUp();
    const insert = db.sqlite.prepare(
      `INSERT INTO files (user_id, kind, id, hash, name, size, codec, state, seq, created_at)
       VALUES (?, 'save', ?, ?, 'n', 1, 'zstd', 'ready', ?, 0)`,
    );
    for (let i = 1; i <= FILE_PAGE + 3; i++)
      insert.run(
        KENJI,
        `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
        '0'.repeat(64),
        i,
      );
    db.sqlite
      .prepare('UPDATE users SET file_seq = ? WHERE id = ?')
      .run(FILE_PAGE + 3, KENJI);
    const first = await listing(env, kenji);
    expect(first.rows).toHaveLength(FILE_PAGE);
    expect(first).toMatchObject({seq: FILE_PAGE, more: true});
    const second = await listing(env, kenji, first.seq);
    expect(second.rows.map(r => r.seq)).toEqual([
      FILE_PAGE + 1,
      FILE_PAGE + 2,
      FILE_PAGE + 3,
    ]);
    expect(second.more).toBe(false);
  });

  it('answers in full, every live file, where tombstones past `since` are forgotten', async () => {
    const {db, env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    await upload(env, kenji, ID2);
    await ask(env, `/api/files/save/${ID1}`, {method: 'DELETE', as: kenji});
    const before = await listing(env, kenji, 0);
    expect(before.full).toBeUndefined();
    // 180 days on, the cleanup forgets ID1's tombstone.
    await cleanFiles(
      {DB: env.DB, FILES: env.FILES as never},
      T0 + TOMBSTONE_MS + 1,
    );
    expect(user(db, KENJI).purged).toBe(6);
    for (const since of [0, 2, 5]) {
      const full = await listing(env, kenji, since);
      expect(full).toEqual({
        rows: [expect.objectContaining({id: ID2, state: 'ready'})],
        seq: 6,
        more: false,
        full: true,
      });
    }
    // A device that saw the tombstone lists on as before.
    expect(await listing(env, kenji, 6)).toEqual({
      rows: [],
      seq: 6,
      more: false,
    });
  });
});

describe('the cleanup pass', () => {
  /** A row left as a crashed upload leaves it: reserved, maybe with bytes. */
  function abandoned(
    db: TestD1,
    r2: TestR2,
    id: string,
    stored: Uint8Array | null,
  ) {
    const b = bytes(100);
    db.sqlite
      .prepare(
        `INSERT INTO files (user_id, kind, id, hash, name, size, codec, state, seq, created_at)
         VALUES (?, 'save', ?, ?, 'n', 100, 'zstd', 'uploading', 1, ?)`,
      )
      .run(KENJI, id, sha256(b), T0);
    db.sqlite
      .prepare(
        'UPDATE users SET file_seq = 1, used_bytes = used_bytes + 100 WHERE id = ?',
      )
      .run(KENJI);
    if (stored)
      r2.objects.set(fileKey(KENJI, 'save', id), {
        bytes: stored,
        sha256: sha256(stored),
      });
  }

  it('leaves an upload alone for an hour', async () => {
    const {db, r2, env} = await setUp();
    abandoned(db, r2, ID1, null);
    await cleanFiles({DB: env.DB, FILES: r2.bucket}, T0 + ABANDONED_MS - 1);
    expect(fileRows(db)).toMatchObject([{state: 'uploading'}]);
  });

  it('finishes an abandoned upload whose bytes are all there', async () => {
    const {db, r2, env, kenji} = await setUp();
    abandoned(db, r2, ID1, bytes(100));
    await cleanFiles({DB: env.DB, FILES: r2.bucket}, T0 + ABANDONED_MS + 1);
    expect(fileRows(db)).toMatchObject([{state: 'ready', seq: 2}]);
    expect(user(db, KENJI).used).toBe(100);
    expect((await listing(env, kenji)).rows).toMatchObject([
      {id: ID1, state: 'ready'},
    ]);
  });

  it.each([
    ['no bytes', null],
    ['a part of them', bytes(50)],
    ['other bytes', bytes(100, 3)],
  ])(
    'drops an abandoned upload with %s, and gives its room back',
    async (_, stored) => {
      const {db, r2, env} = await setUp();
      abandoned(db, r2, ID1, stored);
      await cleanFiles({DB: env.DB, FILES: r2.bucket}, T0 + ABANDONED_MS + 1);
      expect(fileRows(db)).toEqual([]);
      expect(r2.objects.size).toBe(0);
      expect(user(db, KENJI).used).toBe(0);
    },
  );

  it('finishes a delete R2 failed', async () => {
    const {db, r2, env, kenji} = await setUp();
    await upload(env, kenji, ID1);
    r2.failDeletes = true;
    await ask(env, `/api/files/save/${ID1}`, {method: 'DELETE', as: kenji});
    r2.failDeletes = false;
    await cleanFiles({DB: env.DB, FILES: r2.bucket}, T0 + 1);
    expect(fileRows(db)).toMatchObject([{state: 'deleted'}]);
    expect(user(db, KENJI).used).toBe(0);
    expect(r2.objects.size).toBe(0);
  });

  it('forgets tombstones after 180 days, and only those', async () => {
    const {db, r2, env, kenji, aiko} = await setUp();
    await upload(env, kenji, ID1);
    await upload(env, kenji, ID2);
    await ask(env, `/api/files/save/${ID1}`, {method: 'DELETE', as: kenji});
    await ask(
      env,
      `/api/files/save/${ID2}`,
      {method: 'DELETE', as: kenji},
      T0 + 10,
    );
    await upload(env, aiko, ID3);
    await cleanFiles({DB: env.DB, FILES: r2.bucket}, T0 + TOMBSTONE_MS + 5);
    expect(fileRows(db).map(r => r.id)).toEqual([ID3, ID2]);
    expect(user(db, KENJI).purged).toBe(6);
    expect(user(db, AIKO).purged).toBe(0);
  });

  it('deletes objects no row records, in the slice of accounts it takes, and counts the bytes again', async () => {
    const {db, r2, env, kenji, aiko} = await setUp();
    await upload(env, kenji, ID1);
    await upload(env, aiko, ID1);
    const strays = [
      fileKey(KENJI, 'save', ID2),
      fileKey(KENJI, 'replay', ID3),
      `u/${KENJI}/save/odd`,
      fileKey(AIKO, 'save', ID2),
    ];
    for (const key of strays)
      r2.objects.set(key, {bytes: bytes(1), sha256: sha256(bytes(1))});
    db.sqlite.prepare('UPDATE users SET used_bytes = 12345').run();
    // Kenji's id starts with a: the hour that takes slice a.
    await cleanFiles(
      {DB: env.DB, FILES: r2.bucket},
      Date.UTC(2026, 11, 14, 10),
    );
    expect([...r2.objects.keys()].sort()).toEqual(
      [
        fileKey(AIKO, 'save', ID1),
        fileKey(AIKO, 'save', ID2),
        fileKey(KENJI, 'save', ID1),
      ].sort(),
    );
    expect(user(db, KENJI).used).toBe(100);
    expect(user(db, AIKO).used).toBe(12345);
  });

  it('sweeps a slice too large for one run over the runs that follow, then from its start again', async () => {
    const {r2, env} = await setUp();
    const cleanup = {DB: env.DB, FILES: r2.bucket};
    // Slice a, Kenji's, comes round at 10:00 each day.
    const day = (n: number): number => Date.UTC(2026, 11, 14 + n, 10);
    // More objects than one run reads, none of them old enough to go.
    const young = {uploaded: new Date(Date.UTC(2100, 0, 1))};
    for (let i = 0; i < 50; i++)
      r2.objects.set(`u/${KENJI}/save/k${String(i).padStart(2, '0')}`, {
        bytes: bytes(1),
        sha256: sha256(bytes(1)),
        ...young,
      });
    const last = `u/${KENJI}/save/z`;
    r2.objects.set(last, {bytes: bytes(1), sha256: sha256(bytes(1))});
    await cleanFiles(cleanup, day(0));
    expect(r2.objects.has(last)).toBe(true);
    await cleanFiles(cleanup, day(1));
    expect(r2.objects.has(last)).toBe(false);
    // Swept to the end, it starts over.
    const first = `u/${KENJI}/save/a`;
    r2.objects.set(first, {bytes: bytes(1), sha256: sha256(bytes(1))});
    await cleanFiles(cleanup, day(2));
    expect(r2.objects.has(first)).toBe(false);
  });

  it('leaves an object with no row that was written within the day', async () => {
    const {r2, env} = await setUp();
    const now = Date.UTC(2026, 11, 14, 10);
    const key = fileKey(KENJI, 'save', ID2);
    // A retry of a failed upload, its row not seen by the sweep yet.
    r2.objects.set(key, {
      bytes: bytes(1),
      sha256: sha256(bytes(1)),
      uploaded: new Date(now - ORPHAN_MS + 60_000),
    });
    await cleanFiles({DB: env.DB, FILES: r2.bucket}, now);
    expect(r2.objects.has(key)).toBe(true);
    r2.objects.get(key)!.uploaded = new Date(now - ORPHAN_MS - 1);
    await cleanFiles({DB: env.DB, FILES: r2.bucket}, now);
    expect(r2.objects.has(key)).toBe(false);
  });
});
