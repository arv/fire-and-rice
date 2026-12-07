import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {committedArt, partName, PARTS} from './shipArtPlugin.ts';

describe('the committed art', () => {
  let root = '';
  const put = (name: string, text: string): void =>
    writeFileSync(join(root, 'synty', 'built', name), text);
  /** A file for every part, each under the name of its bytes. */
  const whole = (): Record<string, string> =>
    Object.fromEntries(
      PARTS.map(part => {
        const name = partName(part, Buffer.from(`the ${part}`));
        put(name, `the ${part}`);
        return [part, name];
      }),
    );

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ship-art-'));
    mkdirSync(join(root, 'synty', 'built'), {recursive: true});
  });
  afterEach(() => rmSync(root, {recursive: true, force: true}));

  it('is whole with one file a part, each named by its bytes', () => {
    const names = whole();
    expect(committedArt(root)).toEqual({names, wrong: []});
  });

  it('names the same bytes alike and other bytes otherwise', () => {
    const name = partName('rest', Buffer.from('a'));
    expect(name).toMatch(/^[0-9a-f]{24}\.rest\.bin$/);
    expect(partName('rest', Buffer.from('a'))).toBe(name);
    expect(partName('rest', Buffer.from('b'))).not.toBe(name);
  });

  it('tells a part that is missing', () => {
    expect(committedArt(root).wrong).toEqual(PARTS.map(part => `no ${part}`));
  });

  it('tells a file whose bytes are not the ones it is named for', () => {
    const names = whole();
    put(names['rest']!, 'other bytes');
    const {wrong} = committedArt(root);
    expect(wrong).toHaveLength(1);
    expect(wrong[0]).toContain(names['rest']);
  });

  it('tells two files for one part, as two merged makings leave', () => {
    whole();
    put(partName('rest', Buffer.from('another')), 'another');
    const {names, wrong} = committedArt(root);
    expect(names.rest).toBeUndefined();
    expect(wrong).toHaveLength(1);
    expect(wrong[0]).toMatch(/^2 files for rest/);
  });

  it('tells a file of no part', () => {
    whole();
    put('24ea97074c706316b03e5b2a.old.bin', 'x');
    expect(committedArt(root).wrong).toEqual([
      'of no part: 24ea97074c706316b03e5b2a.old.bin',
    ]);
  });
});
