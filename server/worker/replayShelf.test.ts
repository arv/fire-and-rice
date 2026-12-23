import {zstdDecompressSync} from 'node:zlib';
import {describe, expect, it} from 'vitest';
import {
  REPLAY_FORMAT,
  parseReplay,
  serializeReplay,
  type ReplayData,
} from '../../src/protocol/replay.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import * as CommandKind from '../../src/sim/ids/commandKindEnum.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import {budgetAddress} from '../src/address.ts';
import {
  MAX_STORED_BYTES,
  MAX_STORED_REPLAYS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS_PER_HOUR,
  isReplayId,
  type ReplaySummary,
} from '../src/shelf.ts';
import {
  STORE_GRACE_MS,
  cleanShelf,
  placeOf,
  pruneShelf,
  replayShelfRoute,
  shelfKey,
  type ShelfEnv,
} from './replayShelf.ts';
import {TestD1} from './testD1.ts';
import {TestR2} from './testR2.ts';

const ORIGIN = 'https://fireandrice.app';
const SHELF = `${ORIGIN}/api/all-replays`;
const HOUR_MS = 60 * 60_000;

function sampleReplay(over: Partial<ReplayData> = {}): ReplayData {
  return {
    format: REPLAY_FORMAT,
    replayVersion: REPLAY_VERSION,
    savedAt: '2026-01-01T00:00:00.000Z',
    config: {
      seed: 4242,
      players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
      myPlayerId: 0,
    },
    commands: [
      {tick: 5, commands: [{playerId: 0, cmd: {kind: CommandKind.surrender}}]},
      {tick: 9, commands: [{playerId: 1, cmd: {kind: CommandKind.surrender}}]},
    ],
    endTick: 1200,
    ...over,
  };
}

function setUp(key?: string) {
  const db = new TestD1();
  const r2 = new TestR2();
  const env: ShelfEnv = {
    DB: db.d1,
    FILES: r2.bucket as unknown as ShelfEnv['FILES'],
    ...(key ? {REPLAY_KEY: key} : {}),
  };
  const pending: Promise<unknown>[] = [];
  const ctx = {waitUntil: (p: Promise<unknown>) => void pending.push(p)};
  const send = async (request: Request): Promise<Response> => {
    const res = await replayShelfRoute(request, env, ctx);
    await Promise.all(pending.splice(0));
    if (!res) throw new Error(`not the shelf's: ${request.url}`);
    return res;
  };
  const post = (
    body: BodyInit,
    opts: {
      query?: string;
      ip?: string;
      headers?: Record<string, string>;
      cf?: object;
    } = {},
  ): Promise<Response> => {
    const request = new Request(`${SHELF}${opts.query ?? ''}`, {
      method: 'POST',
      body,
      headers: {
        'content-type': 'text/plain;charset=UTF-8',
        'cf-connecting-ip': opts.ip ?? '203.0.113.7',
        ...opts.headers,
      },
      duplex: 'half',
    } as RequestInit);
    if (opts.cf) Object.defineProperty(request, 'cf', {value: opts.cf});
    return send(request);
  };
  const get = (path = ''): Promise<Response> =>
    send(new Request(`${SHELF}${path}`));
  const rows = () =>
    db.sqlite
      .prepare('SELECT id, size, ready FROM shelf_replays ORDER BY id')
      .all() as {id: string; size: number; ready: number}[];
  return {db, r2, env, ctx, send, post, get, rows};
}

async function listing(res: Response): Promise<ReplaySummary[]> {
  expect(res.status).toBe(200);
  return ((await res.json()) as {replays: ReplaySummary[]}).replays;
}

describe('filing a recording', () => {
  it('stores the screened replay compressed, lists it and hands it back', async () => {
    const {r2, post, get, rows} = setUp();
    // A field no replay has: the screen drops it before anything is kept.
    const raw = JSON.stringify({...sampleReplay(), smuggled: 'x'.repeat(500)});
    const res = await post(raw, {
      query: '?source=net&ending=abandoned',
      cf: {country: 'se', regionCode: 'AB', city: 'Stockholm'},
    });
    expect(res.status).toBe(201);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const {id} = (await res.json()) as {id: string};
    expect(isReplayId(id)).toBe(true);

    const screened = serializeReplay(parseReplay(raw)!);
    expect(screened).not.toContain('smuggled');
    const stored = r2.objects.get(shelfKey(id))!.bytes;
    expect(zstdDecompressSync(stored).toString('utf8')).toBe(screened);
    expect(stored.byteLength).toBeLessThan(screened.length);
    expect(rows()).toEqual([{id, size: stored.byteLength, ready: 1}]);

    const [row, ...others] = await listing(await get());
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      id,
      bytes: new TextEncoder().encode(screened).byteLength,
      source: 'net',
      ending: 'abandoned',
      replayVersion: REPLAY_VERSION,
      endTick: 1200,
      seed: 4242,
      seat: 0,
      seats: [{kind: 'human'}, {kind: 'ai'}],
      commands: 2,
      chat: 0,
      location: {country: 'SE', region: 'AB', city: 'Stockholm'},
    });

    const one = await get(`/${id}`);
    expect(one.status).toBe(200);
    expect(one.headers.get('content-type')).toBe('application/json');
    expect(await one.text()).toBe(screened);
  });

  it('defaults a garbled label rather than refusing the recording', async () => {
    const {post, get} = setUp();
    await post(serializeReplay(sampleReplay()), {
      query: '?source=bogus&ending=nope',
    });
    expect(await listing(await get())).toMatchObject([
      {source: 'solo', ending: 'decided'},
    ]);
  });

  it('lists newest first', async () => {
    const {post, get} = setUp();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const res = await post(serializeReplay(sampleReplay({endTick: i + 1})));
      ids.push(((await res.json()) as {id: string}).id);
      await new Promise(r => setTimeout(r, 2));
    }
    const rows = await listing(await get());
    expect(rows.map(r => r.id)).toEqual(ids.toReversed());
  });

  it('refuses what is not a replay, and keeps nothing', async () => {
    const {r2, post, rows} = setUp();
    for (const body of ['', 'not json', '{"format":"serf-replay"}']) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({error: 'unreadable'});
    }
    expect(rows()).toEqual([]);
    expect(r2.objects.size).toBe(0);
  });

  it('refuses a body past the cap, declared or streamed', async () => {
    const {r2, post, rows} = setUp();
    const declared = await post('{}', {
      headers: {'content-length': String(MAX_UPLOAD_BYTES + 1)},
    });
    expect(declared.status).toBe(413);
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const streamed = await post(
      new ReadableStream<Uint8Array>({
        pull(c) {
          sent += chunk.byteLength;
          c.enqueue(chunk);
          if (sent > MAX_UPLOAD_BYTES * 2) c.close();
        },
      }),
    );
    expect(streamed.status).toBe(413);
    // It stopped reading soon after the cap, not at the end of the body.
    expect(sent).toBeLessThan(MAX_UPLOAD_BYTES + 4 * chunk.byteLength);
    expect(rows()).toEqual([]);
    expect(r2.objects.size).toBe(0);
  });

  it('takes back its row when R2 refuses the bytes', async () => {
    const {r2, post, rows} = setUp();
    r2.onPut = () => {
      throw new Error('R2 is down');
    };
    const res = await post(serializeReplay(sampleReplay()));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({error: 'storage'});
    expect(rows()).toEqual([]);
    expect(r2.objects.size).toBe(0);
  });
});

describe('the hourly budget', () => {
  it('holds an address to its uploads an hour, and no other', async () => {
    const {db, post, rows} = setUp();
    const body = serializeReplay(sampleReplay());
    for (let i = 0; i < MAX_UPLOADS_PER_HOUR; i++) {
      expect((await post(body)).status).toBe(201);
    }
    const refused = await post(body);
    expect(refused.status).toBe(429);
    expect(rows()).toHaveLength(MAX_UPLOADS_PER_HOUR);
    // Refused uploads, unreadable ones included, count too: the budget is
    // spent before the body is read.
    expect((await post('junk', {ip: '198.51.100.1'})).status).toBe(400);
    expect((await post(body, {ip: '198.51.100.1'})).status).toBe(201);
    // An hour on, the first address may upload again.
    db.sqlite.prepare('UPDATE shelf_uploads SET at = at - ?').run(HOUR_MS);
    expect((await post(body)).status).toBe(201);
  });

  it('counts an IPv6 address by its /64', async () => {
    const {post} = setUp();
    const body = serializeReplay(sampleReplay());
    for (let i = 0; i < MAX_UPLOADS_PER_HOUR; i++) {
      expect((await post(body, {ip: `2001:db8:1:2::${i + 1}`})).status).toBe(
        201,
      );
    }
    expect((await post(body, {ip: '2001:db8:1:2:ffff::9'})).status).toBe(429);
    expect((await post(body, {ip: '2001:db8:1:3::1'})).status).toBe(201);
  });

  it('reads an address the same however it is written', () => {
    const p = '2001:db8:0:a::/64';
    expect(budgetAddress('2001:db8::a:0:0:0:1')).toBe(p);
    expect(budgetAddress('2001:0db8:0000:000a:1:2:3:4')).toBe(p);
    expect(budgetAddress('2001:DB8:0:A::')).toBe(p);
    expect(budgetAddress('::1')).toBe('0:0:0:0::/64');
    expect(budgetAddress('203.0.113.7')).toBe('203.0.113.7');
    // An IPv4 address written as IPv6 is still its own address.
    expect(budgetAddress('::ffff:203.0.113.7')).toBe('::ffff:203.0.113.7');
    expect(budgetAddress('unknown')).toBe('unknown');
  });
});

describe('reading the shelf', () => {
  it('answers 404 for an id that is not one or names nothing', async () => {
    const {get} = setUp();
    for (const path of ['/nope', '/..%2Fu%2Fx', '/20260101-000000000-abcdef']) {
      const res = await get(path);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({error: 'not found'});
    }
  });

  it('wants the key when one is set, for reading only', async () => {
    const {post, get} = setUp('s3cret');
    const res = await post(serializeReplay(sampleReplay()));
    expect(res.status).toBe(201);
    const {id} = (await res.json()) as {id: string};
    for (const path of ['', `/${id}`, '?key=wrong', `/${id}?key=wrong`]) {
      expect((await get(path)).status).toBe(404);
    }
    expect(await listing(await get('?key=s3cret'))).toHaveLength(1);
    expect((await get(`/${id}?key=s3cret`)).status).toBe(200);
  });

  it('answers a preflight, and 405 to any other method', async () => {
    const {send} = setUp();
    const pre = await send(new Request(SHELF, {method: 'OPTIONS'}));
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-methods')).toContain('POST');
    const put = await send(new Request(SHELF, {method: 'PUT', body: 'x'}));
    expect(put.status).toBe(405);
    const post = await send(new Request(`${SHELF}/x`, {method: 'POST'}));
    expect(post.status).toBe(405);
  });

  it('leaves every other path alone, the account API included', async () => {
    const {env, ctx} = setUp();
    for (const path of ['/api/me', '/api/all-replaysx', '/api/names/x', '/']) {
      expect(
        await replayShelfRoute(new Request(`${ORIGIN}${path}`), env, ctx),
      ).toBeNull();
    }
  });

  it('places an upload only where Cloudflare could', () => {
    expect(placeOf(undefined)).toBeUndefined();
    expect(placeOf({country: 'XX'} as Request['cf'])).toBeUndefined();
    expect(placeOf({country: 'T1'} as Request['cf'])).toBeUndefined();
    expect(placeOf({country: 'JP', city: ''} as Request['cf'])).toEqual({
      country: 'JP',
    });
  });
});

describe('keeping the shelf in bounds', () => {
  /** Rows and objects as the store leaves them, minted in id order. */
  function fill(
    s: ReturnType<typeof setUp>,
    n: number,
    size: number,
    opts: {ready?: number; at?: number; from?: number} = {},
  ): string[] {
    const ids: string[] = [];
    const insert = s.db.sqlite.prepare(
      'INSERT INTO shelf_replays (id, uploaded_ms, size, summary, ready) VALUES (?, ?, ?, ?, ?)',
    );
    const from = opts.from ?? 0;
    for (let i = from; i < from + n; i++) {
      const id = `20260101-${String(i).padStart(9, '0')}-abcdef`;
      insert.run(id, opts.at ?? 0, size, JSON.stringify({id}), opts.ready ?? 1);
      s.r2.objects.set(shelfKey(id), {bytes: new Uint8Array(1), sha256: ''});
      ids.push(id);
    }
    return ids;
  }

  it('drops the oldest past the count', async () => {
    const s = setUp();
    const ids = fill(s, MAX_STORED_REPLAYS + 2, 1);
    expect(await pruneShelf(s.env)).toBe(2);
    expect(s.rows().map(r => r.id)).toEqual(ids.slice(2));
    expect(s.r2.objects.has(shelfKey(ids[0]!))).toBe(false);
    expect(s.r2.objects.has(shelfKey(ids[2]!))).toBe(true);
  });

  it('drops the oldest past the bytes', async () => {
    const s = setUp();
    const ids = fill(s, 5, MAX_STORED_BYTES / 4);
    expect(await pruneShelf(s.env)).toBe(1);
    expect(s.rows().map(r => r.id)).toEqual(ids.slice(1));
  });

  it('lists only a recording whose bytes are stored', async () => {
    const s = setUp();
    fill(s, 1, 1, {ready: 0});
    const [ready] = fill(s, 1, 1, {from: 1});
    expect(await listing(await s.get())).toEqual([{id: ready}]);
  });

  it('prunes after an upload', async () => {
    const s = setUp();
    fill(s, MAX_STORED_REPLAYS, 1);
    expect((await s.post(serializeReplay(sampleReplay()))).status).toBe(201);
    expect(s.rows()).toHaveLength(MAX_STORED_REPLAYS);
  });

  it('keeps the rows when R2 will not delete their bytes', async () => {
    const s = setUp();
    fill(s, MAX_STORED_REPLAYS + 1, 1);
    s.r2.failDeletes = true;
    await expect(pruneShelf(s.env)).rejects.toThrow();
    expect(s.rows()).toHaveLength(MAX_STORED_REPLAYS + 1);
  });

  it('sweeps a wrecked upload and old budget stamps on the cron pass', async () => {
    const s = setUp();
    const now = Date.UTC(2026, 11, 15);
    fill(s, 1, 1, {ready: 0, at: now - STORE_GRACE_MS - 1});
    const [fresh] = fill(s, 1, 1, {ready: 0, at: now, from: 1});
    const stamp = s.db.sqlite.prepare(
      'INSERT INTO shelf_uploads (addr, at) VALUES (?, ?)',
    );
    stamp.run('a', now - HOUR_MS);
    stamp.run('b', now - 1);
    await cleanShelf(s.env, now);
    expect(s.rows().map(r => r.id)).toEqual([fresh]);
    expect([...s.r2.objects.keys()]).toEqual([shelfKey(fresh!)]);
    expect(s.db.sqlite.prepare('SELECT addr FROM shelf_uploads').all()).toEqual(
      [{addr: 'b'}],
    );
  });
});
