import {describe, expect, it, vi} from 'vitest';
import {
  AVATAR_MAX_BYTES,
  avatarSource,
  fetchAvatar,
  refreshAvatar,
} from './avatar.ts';
import {TestD1} from './testD1.ts';

const SOURCE = 'https://lh3.googleusercontent.com/a/ACg8ocK=s96-c';

function serving(response: () => Response): typeof fetch {
  return vi.fn(async () => response()) as typeof fetch;
}

/** A body sent in pieces, with no length said beforehand. */
function streamed(pieces: number[], type = 'image/png'): Response {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const n of pieces) c.enqueue(new Uint8Array(n).fill(1));
      c.close();
    },
  });
  return new Response(body, {headers: {'content-type': type}});
}

describe('avatarSource', () => {
  it('asks Google’s picture host for the small square, whatever size was named', () => {
    for (const picture of [
      'https://lh3.googleusercontent.com/a/ACg8ocK=s96-c',
      'https://lh3.googleusercontent.com/a/ACg8ocK=s1024',
      'https://lh3.googleusercontent.com/a/ACg8ocK',
      'https://lh3.googleusercontent.com/a/ACg8ocK=s96-c?x=1#y',
    ])
      expect(avatarSource(picture)).toBe(SOURCE);
    // An older address names a file, which takes no size options.
    expect(
      avatarSource(
        'https://lh5.googleusercontent.com/-x/s96-c/photo.jpg?sz=50',
      ),
    ).toBe('https://lh5.googleusercontent.com/-x/s96-c/photo.jpg');
  });

  it('refuses any other address', () => {
    for (const picture of [
      undefined,
      '',
      'not a url',
      'http://lh3.googleusercontent.com/a/x',
      'https://googleusercontent.com.evil.example/a/x',
      'https://evil.example/lh3.googleusercontent.com/a/x',
      'https://lh3.googleusercontent.com:8443/a/x',
      'https://me@lh3.googleusercontent.com/a/x',
      'data:image/png;base64,AAAA',
    ])
      expect(avatarSource(picture)).toBe(null);
  });
});

describe('fetchAvatar', () => {
  it('keeps a small image as it came, its type in lower case', async () => {
    const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const got = await fetchAvatar(
      SOURCE,
      serving(
        () =>
          new Response(bytes, {
            headers: {'content-type': 'Image/JPEG; charset=binary'},
          }),
      ),
    );
    expect(got).toEqual({type: 'image/jpeg', bytes});
  });

  it('takes exactly the most bytes, counted as they stream', async () => {
    const got = await fetchAvatar(
      SOURCE,
      serving(() => streamed([AVATAR_MAX_BYTES - 1000, 1000])),
    );
    expect(got?.bytes.length).toBe(AVATAR_MAX_BYTES);
  });

  it('refuses one byte more, though no length was said', async () => {
    expect(
      await fetchAvatar(
        SOURCE,
        serving(() => streamed([AVATAR_MAX_BYTES, 1])),
      ),
    ).toBe(null);
  });

  it('refuses a said length past the most, without reading it', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull() {
        throw new Error('read');
      },
    });
    const res = new Response(body, {
      headers: {
        'content-type': 'image/png',
        'content-length': String(AVATAR_MAX_BYTES + 1),
      },
    });
    expect(
      await fetchAvatar(
        SOURCE,
        serving(() => res),
      ),
    ).toBe(null);
  });

  it.each([
    ['an SVG, which can hold a script', 'image/svg+xml'],
    ['a page', 'text/html'],
    ['no type at all', ''],
  ])('refuses %s', async (_, type) => {
    const res = new Response(new Uint8Array(8), {
      headers: type ? {'content-type': type} : {},
    });
    expect(
      await fetchAvatar(
        SOURCE,
        serving(() => res),
      ),
    ).toBe(null);
  });

  it('gives up on a failure, an empty answer or a network error', async () => {
    expect(
      await fetchAvatar(
        SOURCE,
        serving(
          () =>
            new Response(new Uint8Array(8), {
              status: 403,
              headers: {'content-type': 'image/png'},
            }),
        ),
      ),
    ).toBe(null);
    expect(
      await fetchAvatar(
        SOURCE,
        serving(() => streamed([])),
      ),
    ).toBe(null);
    expect(
      await fetchAvatar(SOURCE, (async () => {
        throw new TypeError('network');
      }) as typeof fetch),
    ).toBe(null);
  });

  it('follows no redirect, which could lead off Google’s picture host', async () => {
    const fetchFn = serving(
      () =>
        new Response(null, {
          status: 302,
          headers: {location: 'https://evil.example/x.png'},
        }),
    );
    expect(await fetchAvatar(SOURCE, fetchFn)).toBe(null);
    expect(vi.mocked(fetchFn).mock.calls[0]![1]).toMatchObject({
      redirect: 'manual',
    });
  });

  it('gives up when Google is too slow', async () => {
    vi.useFakeTimers();
    try {
      const slow = (async (_: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_ok, fail) =>
          init!.signal!.addEventListener('abort', () =>
            fail(init!.signal!.reason),
          ),
        )) as typeof fetch;
      const got = fetchAvatar(SOURCE, slow);
      await vi.advanceTimersByTimeAsync(3000);
      expect(await got).toBe(null);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('refreshAvatar', () => {
  /** Two sign-ins of one player at once: what each brings, at its time. */
  async function race(
    later: number,
  ): Promise<{type: string; updated_at: number} | undefined> {
    const db = new TestD1();
    db.sqlite
      .prepare(
        "INSERT INTO users (id, created_at, display_name) VALUES ('u1', 0, 'Kenji')",
      )
      .run();
    const as = (type: string): typeof fetch =>
      serving(
        () =>
          new Response(new Uint8Array(8), {headers: {'content-type': type}}),
      );
    // The later sign-in finishes first; the earlier one lands after it.
    await refreshAvatar(db.d1, 'u1', SOURCE, later, as('image/png'));
    await refreshAvatar(db.d1, 'u1', SOURCE, 1000, as('image/jpeg'));
    await refreshAvatar(db.d1, 'u1', undefined, 1000);
    return db.sqlite.prepare('SELECT type, updated_at FROM avatars').get() as
      | {type: string; updated_at: number}
      | undefined;
  }

  it('lets the later of two sign-ins stand, whichever finishes last', async () => {
    expect(await race(2000)).toEqual({type: 'image/png', updated_at: 2000});
  });

  it('lets one at the same moment replace it', async () => {
    expect(await race(1000)).toBe(undefined);
  });
});
