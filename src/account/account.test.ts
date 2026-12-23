import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Me, SignedUp} from '../protocol/account.ts';
import {fetchMe, rename, signUp} from './account.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The server, answering every request with this body. */
function answering(body: unknown, status = 200): ReturnType<typeof vi.fn> {
  const fetchFn = vi.fn(async () => Response.json(body, {status}));
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const AVATAR = '/api/me/avatar?v=abcdefghijklmnop';

describe('the player’s picture', () => {
  it('comes with who is signed in', async () => {
    const me: Me = {signedIn: true, id: 'k1', name: 'Kenji', avatar: AVATAR};
    answering(me);
    expect(await fetchMe()).toEqual(me);
  });

  it('stays through a rename, so the button keeps showing it', async () => {
    const fetchFn = answering({
      signedIn: true,
      id: 'k1',
      name: 'Hiro',
      avatar: AVATAR,
    });
    expect(await rename('Hiro')).toEqual({
      ok: true,
      me: {signedIn: true, id: 'k1', name: 'Hiro', avatar: AVATAR},
    });
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/me/name',
      expect.objectContaining({method: 'PUT'}),
    );
  });

  it('is not made up where the server sent none', async () => {
    const made: SignedUp = {
      signedIn: true,
      id: 'k1',
      name: 'Kenji',
      returnTo: '/#campaign',
    };
    answering(made);
    expect(await signUp('Kenji')).toEqual({
      ok: true,
      me: {signedIn: true, id: 'k1', name: 'Kenji'},
      returnTo: '/#campaign',
    });
  });
});
