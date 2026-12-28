import {afterEach, describe, expect, it, vi} from 'vitest';
import {installOpfs} from '../platform/opfsMock';
import {dropNote, importDropped} from './importDrop';

afterEach(() => vi.unstubAllGlobals());

const saveText = JSON.stringify({
  fmt: 'serf-save-v3',
  meta: {world: 1},
  world: '{"version":1}',
});
const file = (text: string, name: string): File => new File([text], name);

describe('files dropped on the start screen', () => {
  it('files a save, and says a stranger is not one', async () => {
    const opfs = installOpfs();
    const r = await importDropped([
      file(saveText, 'my village.json'),
      file('hello', 'notes.txt'),
    ]);
    expect(r.filed).toEqual([{name: 'my village', kind: 'save'}]);
    expect(r.unreadable).toBe(1);
    expect(Object.keys(opfs.dump('saves'))).toEqual(['my village.json']);
    expect(dropNote(r, 2)).toContain('Imported “my village” to saved games');
    expect(dropNote(r, 2)).toContain('1 could not be imported');
  });

  it('never overwrites a file of the same name', async () => {
    const opfs = installOpfs();
    opfs.put('saves', 'same.json', 'precious');
    const r = await importDropped([file(saveText, 'same.json')]);
    expect(r.filed[0]!.name).toBe('same (2)');
    expect(opfs.dump('saves')['same.json']).toBe('precious');
  });

  it('says when nothing could be read, or stored', async () => {
    installOpfs();
    const none = await importDropped([file('x', 'a.json')]);
    expect(dropNote(none, 1)).toMatch(/Not a saved game or replay/);
    vi.stubGlobal('navigator', {});
    const denied = await importDropped([file(saveText, 'a.json')]);
    expect(dropNote(denied, 1)).toMatch(/storage is unavailable/);
  });
});
