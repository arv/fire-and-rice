/**
 * Saved games and replays on the wire (docs/login.md, "Syncing" and
 * "Uploads and quota"): what the file routes take and answer, and the
 * bounds on both. The server enforces the bounds
 * (server/worker/fileRoutes.ts); the client keeps to them anyway.
 *
 * A file travels and is stored compressed (FILE_CODECS): its size, its hash
 * and the quota all count the compressed bytes, which are the bytes R2
 * holds. The server never decompresses one.
 */

export const FILE_KINDS = ['save', 'replay'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export function isFileKind(kind: string): kind is FileKind {
  return (FILE_KINDS as readonly string[]).includes(kind);
}

/** A file's id: a random UUID, lowercase, as crypto.randomUUID makes. */
const FILE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function isFileId(id: string): boolean {
  return FILE_ID.test(id);
}

/** How a stored file is compressed, recorded on its row so that a file
 * keeps opening after the client moves on to another codec. Only zstd
 * (RFC 8878) now, with no dictionary. */
export const FILE_CODECS = ['zstd'] as const;
export type FileCodec = (typeof FILE_CODECS)[number];

export function isFileCodec(codec: string): codec is FileCodec {
  return (FILE_CODECS as readonly string[]).includes(codec);
}

/** The zstd level files are written with (docs/login.md, "Compression"):
 * by the client's wasm codec (src/account/fileCodec.ts), and by the Worker's
 * native one for the anonymous replay shelf. */
export const ZSTD_LEVEL = 9;

const MB = 1024 * 1024;

/** The R2 bytes one account may hold, saves and replays together. */
export const QUOTA_BYTES = 500 * MB;

/** The most compressed bytes one file may run to. */
export const FILE_MAX_BYTES = 500 * MB;

/** The most rows of one kind an account may hold, tombstones included. */
export const FILE_ROW_LIMIT = 2000;

/** The most rows one page of GET /api/files answers. */
export const FILE_PAGE = 500;

/** A file's display name: what fileStore names files by (src/platform/fileStore.ts). */
export const FILE_NAME = /^[\w .()-]{1,64}$/;

/** The most bytes of the head a row shows (JSON). */
export const FILE_META_MAX_BYTES = 512;

/** The headers an upload declares its file by. The name and the head are
 * percent-encoded, so that any text survives a header. */
export const FILE_HEADERS = {
  name: 'x-file-name',
  hash: 'x-file-hash',
  size: 'x-file-size',
  codec: 'x-file-codec',
  meta: 'x-file-meta',
} as const;

/** A row of GET /api/files. `deleted` is a tombstone (a row being deleted,
 * or deleted): every device deletes its copy. A file still uploading is
 * never listed. */
export type FileRow =
  | {
      kind: FileKind;
      id: string;
      state: 'ready';
      seq: number;
      name: string;
      /** SHA-256 of the stored (compressed) bytes, 64 hex digits. */
      hash: string;
      /** The stored (compressed) bytes. */
      size: number;
      codec: FileCodec;
      /** The head a row shows, as the uploader declared it; null for none. */
      meta: string | null;
    }
  | {kind: FileKind; id: string; state: 'deleted'; seq: number};

/** GET /api/files?since=<seq>: the rows changed after `since`, in `seq`
 * order, up to FILE_PAGE; `seq` is where the next page starts, and `more`
 * says there is one. With `full`, `since` was older than a tombstone the
 * server has forgotten: `rows` is then every live file, and the device
 * reconciles in full. */
export interface FilesBody {
  rows: FileRow[];
  seq: number;
  more: boolean;
  full?: true;
}

/** What a refused or answered upload or delete says, beside its status:
 *
 *   201 stored       the file is stored
 *   200 have         already stored, with the same hash and size
 *   412 conflict     the id is taken by other bytes: give the file a new id
 *   423 busy         an upload of this id is under way: try later
 *   410 deleted      the id is deleted, for good
 *   507 full         the quota has no room for it
 *   507 too-many     the account holds FILE_ROW_LIMIT files of this kind
 *   422 mismatch     the bytes that came were not the ones declared
 */
export type FileAnswer =
  | 'stored'
  | 'have'
  | 'conflict'
  | 'busy'
  | 'deleted'
  | 'full'
  | 'too-many'
  | 'mismatch';

export interface FileAnswerBody {
  status: FileAnswer;
  /** With `full`: the bytes the account holds, and its quota. */
  used?: number;
  quota?: number;
}

/** Where R2 keeps a file. */
export function fileKey(userId: string, kind: FileKind, id: string): string {
  return `u/${userId}/${kind}/${id}`;
}
