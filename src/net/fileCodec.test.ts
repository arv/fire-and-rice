import {createHash} from 'node:crypto';
import {describe, expect, it} from 'vitest';
import {CODEC, decodeFile, encodeFile} from './fileCodec.ts';

const SAVE = JSON.stringify({
  fmt: 'serf-save-v3',
  meta: {world: 9},
  world: JSON.stringify({units: Array.from({length: 2000}, (_, i) => i % 50)}),
  explored: 'AAAA'.repeat(500),
});

describe('a file as it travels', () => {
  it('comes back the same, and is far smaller on the way', async () => {
    const {bytes, hash} = await encodeFile(SAVE);
    expect(bytes.byteLength).toBeLessThan(SAVE.length / 10);
    expect(await decodeFile(bytes, CODEC, hash)).toEqual({text: SAVE});
  });

  it('is known by the SHA-256 of its compressed bytes, which R2 stores', async () => {
    const {bytes, hash} = await encodeFile(SAVE);
    expect(hash).toBe(createHash('sha256').update(bytes).digest('hex'));
    // The same text compresses to the same bytes: an upload tried again
    // declares the same hash.
    expect((await encodeFile(SAVE)).hash).toBe(hash);
  });

  it('is refused where its bytes are not the ones named, or its codec unknown', async () => {
    const {bytes, hash} = await encodeFile(SAVE);
    const damaged = bytes.slice();
    damaged[20] = damaged[20]! ^ 1;
    expect(await decodeFile(damaged, CODEC, hash)).toEqual({fault: 'damaged'});
    expect(await decodeFile(bytes, 'gzip', hash)).toEqual({
      fault: 'unreadable',
    });
    // Named rightly, but no zstd frame at all.
    const junk = new TextEncoder().encode('not compressed');
    const junkHash = createHash('sha256').update(junk).digest('hex');
    expect(await decodeFile(junk, CODEC, junkHash)).toEqual({
      fault: 'unreadable',
    });
  });

  it('keeps any text, not only ASCII', async () => {
    const text = JSON.stringify({name: '火米 ＫＥＮＪＩ', accent: 'café'});
    const {bytes, hash} = await encodeFile(text);
    expect(await decodeFile(bytes, CODEC, hash)).toEqual({text});
  });
});
