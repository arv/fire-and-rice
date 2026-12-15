/**
 * For tests: the part of R2's API the file routes use, in memory. As R2
 * does, a put that is given a SHA-256 keeps nothing unless the bytes match
 * it, and a put whose stream fails keeps nothing at all.
 */
import {createHash} from 'node:crypto';
import type {FileBucket} from './fileRoutes.ts';

interface Stored {
  bytes: Uint8Array;
  sha256: string;
  /** When it was written, as R2 lists it. */
  uploaded?: Date;
}

function object(key: string, {bytes, sha256}: Stored) {
  return {
    key,
    size: bytes.byteLength,
    checksums: {sha256: Uint8Array.from(Buffer.from(sha256, 'hex')).buffer},
    body: new Blob([bytes]).stream(),
  };
}

export class TestR2 {
  readonly objects = new Map<string, Stored>();
  /** Fail every delete, as an R2 outage does. */
  failDeletes = false;
  /** The clock puts are stamped by. */
  now: () => number = () => Date.now();
  /** Called as a put starts, before it reads its stream. */
  onPut: (key: string) => void = () => {};

  async put(
    key: string,
    value: ReadableStream<Uint8Array>,
    options: {sha256?: string} = {},
  ) {
    this.onPut(key);
    const bytes = new Uint8Array(await new Response(value).arrayBuffer());
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (options.sha256 !== undefined && options.sha256 !== sha256)
      throw new Error('put: the SHA-256 does not match');
    const stored = {bytes, sha256, uploaded: new Date(this.now())};
    this.objects.set(key, stored);
    return object(key, stored);
  }

  async head(key: string) {
    const stored = this.objects.get(key);
    return stored ? object(key, stored) : null;
  }

  async get(key: string) {
    return this.head(key);
  }

  async delete(keys: string | string[]): Promise<void> {
    if (this.failDeletes) throw new Error('R2 is down');
    for (const key of [keys].flat()) this.objects.delete(key);
  }

  async list({prefix = '', cursor}: {prefix?: string; cursor?: string} = {}) {
    // Two keys a page, so that tests page; the cursor is the last key
    // given, so deleting what a page gave skips nothing, as with R2.
    const keys = [...this.objects.keys()]
      .filter(k => k.startsWith(prefix) && (!cursor || k > cursor))
      .sort();
    const page = keys.slice(0, 2);
    const more = keys.length > 2;
    return {
      objects: page.map(key => ({
        key,
        uploaded: this.objects.get(key)!.uploaded ?? new Date(0),
      })),
      truncated: more,
      ...(more ? {cursor: page.at(-1)} : {}),
    };
  }

  /** As the Worker's code sees it. */
  get bucket(): FileBucket & Pick<R2Bucket, 'list'> {
    return this as unknown as FileBucket & Pick<R2Bucket, 'list'>;
  }
}
