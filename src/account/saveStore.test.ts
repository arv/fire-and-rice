import {afterEach, describe, expect, it, vi} from 'vitest';
import {installOpfs} from '../platform/opfsMock';
import {DEFAULT_MAP_SIZE, tileCount} from '../shared/grid';
import {WORLD_SAVE_VERSION} from '../shared/saveVersion';
import {envelopeSave, type SaveMeta} from './saveEnvelope';
import {
  deleteSaveFile,
  importSaveFile,
  latestSaveName,
  listSaveFiles,
  readSaveFile,
  saveGameFile,
  saveWithNotice,
} from './saveStore';

const TILES = tileCount(DEFAULT_MAP_SIZE);

/** A save as the match writes one: a world string under a metadata head. */
function save(about: Omit<SaveMeta, 'world'> = {}): string {
  return envelopeSave(
    JSON.stringify({version: WORLD_SAVE_VERSION, world: {tick: 7}}),
    new Uint8Array(TILES),
    about,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('the saves shelf', () => {
  it('files each save as its own document and hands them back newest first', async () => {
    installOpfs();
    expect(await saveGameFile('2026-01-01 09.00.00', save())).toBe(
      '2026-01-01 09.00.00',
    );
    expect(await saveGameFile('2026-01-02 09.00.00', save())).toBe(
      '2026-01-02 09.00.00',
    );
    const found = await listSaveFiles();
    expect(found.map(f => f.name)).toEqual([
      '2026-01-02 09.00.00',
      '2026-01-01 09.00.00',
    ]);
    expect(await latestSaveName()).toBe('2026-01-02 09.00.00');
    // Saving twice no longer paves over the first: both worlds are there.
    expect(await readSaveFile('2026-01-01 09.00.00')).not.toBeNull();
  });

  it('reads each row’s badge out of the file head', async () => {
    installOpfs();
    await saveGameFile('mission', save({mission: 'first-mission'}));
    await saveGameFile('skirmish', save({opponents: 3}));
    const byName = new Map((await listSaveFiles()).map(f => [f.name, f.meta]));
    expect(byName.get('mission')).toEqual({
      world: WORLD_SAVE_VERSION,
      mission: 'first-mission',
    });
    expect(byName.get('skirmish')).toEqual({
      world: WORLD_SAVE_VERSION,
      opponents: 3,
    });
  });

  it('lists a save from before the metadata head with nothing to say', async () => {
    const opfs = installOpfs();
    opfs.put(
      'saves',
      'ancient.json',
      JSON.stringify({version: 4, world: {tick: 1}}),
    );
    const [row] = await listSaveFiles();
    expect(row!.name).toBe('ancient');
    expect(row!.meta).toBeUndefined();
    // Nothing to say about the village, but it still says which format
    // wrote it — that much the shelf needs to know whether to offer it.
    expect(row!.world).toBe(4);
  });

  it('reports the format of a save from an older build', async () => {
    // No metadata head, and a world this build cannot read: the row the
    // shelf has to grey out. Offered instead, it took the page down to a
    // blank screen when the worker refused the world.
    const opfs = installOpfs();
    opfs.put(
      'saves',
      'older.json',
      JSON.stringify({fmt: 'serf-save-v2', world: '{"version":3,"world":{}}'}),
    );
    const [row] = await listSaveFiles();
    expect(row!.meta).toBeUndefined();
    expect(row!.world).toBe(3);
  });

  it('deletes one without touching the others', async () => {
    installOpfs();
    await saveGameFile('keep', save());
    await saveGameFile('drop', save());
    await deleteSaveFile('drop');
    expect((await listSaveFiles()).map(f => f.name)).toEqual(['keep']);
  });

  it('files an imported save and refuses a file that is not one', async () => {
    installOpfs();
    const good = await importSaveFile(new File([save()], 'a village.json'));
    expect(good).toEqual({ok: true, name: 'a village'});
    expect(await readSaveFile('a village')).toBe(save());
    expect(
      await importSaveFile(new File(['{"replayVersion":11}'], 'log.json')),
    ).toEqual({
      ok: false,
      reason: 'unrecognized',
    });
    expect(
      await importSaveFile(new File(['not json at all'], 'x.json')),
    ).toEqual({
      ok: false,
      reason: 'unrecognized',
    });
  });

  it('strips the share sheet’s .txt wrapper off an imported name', async () => {
    installOpfs();
    // The sending half wraps a document as text/plain — Chromium's share
    // sheet refuses .json — so arrival must take the wrapper back off,
    // or a shared save refiles as "….txt" instead of under its own name.
    const shared = await importSaveFile(
      new File([save()], '2026-01-03 10.00.00.txt'),
    );
    expect(shared).toEqual({ok: true, name: '2026-01-03 10.00.00'});
    expect(await readSaveFile('2026-01-03 10.00.00')).toBe(save());
  });

  it('files an import whose filename the shelf cannot carry under a datetime', async () => {
    installOpfs();
    const result = await importSaveFile(
      new File([save()], 'saved: 12:04.json'),
    );
    expect(result.ok).toBe(true);
    // Not the dropped name — the stamp minted in its place.
    expect(result.ok && /^\d{4}-\d{2}-\d{2} /.test(result.name)).toBe(true);
  });
});

describe('saving says what happened', () => {
  it('names the file it wrote', async () => {
    installOpfs();
    expect(await saveWithNotice(() => Promise.resolve(save()))).toMatch(
      /^Saved as /,
    );
  });

  it('says so when storage is full, and keeps the earlier save', async () => {
    const opfs = installOpfs();
    await saveGameFile('earlier', save());
    opfs.failWrites('write');
    expect(await saveWithNotice(() => Promise.resolve(save()))).toMatch(
      /^Could not save/,
    );
    expect(Object.keys(opfs.dump('saves'))).toEqual(['earlier.json']);
  });

  it('says so when storage is denied', async () => {
    vi.stubGlobal('navigator', {
      storage: {getDirectory: () => Promise.reject(new Error('denied'))},
    });
    expect(await saveWithNotice(() => Promise.resolve(save()))).toMatch(
      /^Could not save/,
    );
    expect(await listSaveFiles()).toEqual([]);
  });

  it('says so when the world cannot be captured', async () => {
    installOpfs();
    expect(await saveWithNotice(() => Promise.reject(new Error('x')))).toMatch(
      /^Could not save/,
    );
  });

  it('keeps both of two saves made at once', async () => {
    const opfs = installOpfs();
    await Promise.all([
      saveGameFile('same', save()),
      saveGameFile('same', save({opponents: 1})),
    ]);
    expect(Object.keys(opfs.dump('saves')).sort()).toEqual([
      'same (2).json',
      'same.json',
    ]);
  });

  it('lists a damaged, an empty and a newer save without losing the rest', async () => {
    const opfs = installOpfs();
    await saveGameFile('good', save());
    opfs.put('saves', 'cut.json', '{"fmt":"serf-sav');
    opfs.put('saves', 'empty.json', '');
    opfs.put(
      'saves',
      'future.json',
      JSON.stringify({version: WORLD_SAVE_VERSION + 1, world: {}}),
    );
    opfs.failReading('good.json');
    const rows = new Map((await listSaveFiles()).map(f => [f.name, f.world]));
    expect([...rows.keys()].sort()).toEqual(['cut', 'empty', 'future', 'good']);
    expect(rows.get('future')).toBe(WORLD_SAVE_VERSION + 1);
    expect(rows.get('cut')).toBeUndefined();
    // Nothing was deleted or rewritten by looking.
    expect(Object.keys(opfs.dump('saves'))).toHaveLength(4);
  });
});
