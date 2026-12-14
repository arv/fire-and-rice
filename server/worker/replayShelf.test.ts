import {describe, expect, it} from 'vitest';
import {replayShelfRoute} from './replayShelf.ts';

const at = (path: string): URL => new URL(`https://fireandrice.app${path}`);

describe('the replay shelf, until it is ported', () => {
  it('answers its routes as unavailable, in JSON', async () => {
    for (const path of [
      '/api/all-replays',
      '/api/all-replays?source=net&ending=decided',
      '/api/all-replays/abc',
    ]) {
      const res = replayShelfRoute(at(path));
      expect(res?.status).toBe(503);
      expect(res?.headers.get('content-type')).toContain('json');
      expect(await res?.json()).toHaveProperty('error');
    }
  });

  it('leaves every other path alone, the account API included', () => {
    for (const path of ['/api/me', '/api/all-replaysx', '/api/names/x', '/']) {
      expect(replayShelfRoute(at(path))).toBeNull();
    }
  });
});
