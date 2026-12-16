import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';

/**
 * The repository's licensing claims, checked against what it ships. It lives
 * here because every check is a file read, and src's tsconfig keeps node out
 * of the browser tree.
 *
 * The old game's License page also told players that matches are uploaded
 * and what may be done with them. That notice is now the start menu's
 * replay notice (src/ui/ReplayNotice.tsx), checked below; see
 * docs/rebuild/contracts.md, "Replay uploads are on, and disclosed".
 */

const root = join(import.meta.dirname, '..');
const read = (path: string): string => readFileSync(join(root, path), 'utf8');

describe('what the repository says it is licensed under', () => {
  it('says Apache 2.0 in package.json', () => {
    const pkg = JSON.parse(read('package.json')) as {license: string};
    expect(pkg.license).toBe('Apache-2.0');
  });

  it('ships the real Apache text, not a paraphrase of it', () => {
    const license = read('LICENSE');
    expect(license).toContain('Apache License');
    expect(license).toContain('Version 2.0, January 2004');
    expect(license).toContain('3. Grant of Patent License.');
    expect(license).toContain('7. Disclaimer of Warranty.');
    expect(license).toContain('8. Limitation of Liability.');
  });
});

describe('the work that is not ours to license', () => {
  it('is named in NOTICE, and every licence file it names exists', () => {
    const notice = read('NOTICE');
    for (const path of [
      'public/fonts/OFL-SpaceGrotesk.txt',
      'public/fonts/OFL-LilitaOne.txt',
      'public/fonts/OFL-Nunito.txt',
      'public/fonts/OFL-YujiBoku.txt',
      'public/fonts/OFL-ShipporiMinchoB1.txt',
    ]) {
      expect(() => read(path)).not.toThrow();
      expect(notice).toContain(path);
    }
  });
});

describe('what the replay notice tells players', () => {
  const NOTICE = 'src/ui/ReplayNotice.tsx';
  /** The notice with its comments taken out, which is roughly its copy. */
  const copy = (): string =>
    read(NOTICE)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\s+/g, ' ');
  /** A limit the shelf's rules export, read off the source as written. */
  const shelfLimit = (name: string): string =>
    new RegExp(`export const ${name} = ([^;]+);`).exec(
      read('server/src/shelf.ts'),
    )?.[1] ?? '';

  it('says matches may be kept and used as training data', () => {
    // Checked as a claim, not as a turn of phrase: the words may be
    // rewritten, the disclosure may not quietly go missing.
    expect(copy()).toContain('training data');
    expect(copy()).toContain('computer players');
  });

  it('keeps the shelf’s pruning from reading as a promise of deletion', () => {
    expect(copy()).toContain('not a promise of deletion');
    expect(copy()).toContain('cannot be untaught');
  });

  it('says the shelf is public, where, and what the server adds', () => {
    expect(copy()).toContain('href="/all-replays"');
    expect(copy()).toContain('public');
    expect(copy()).toContain('city');
    expect(copy()).toContain('R2');
  });

  it('states the shelf’s limits as the server sets them', () => {
    // A change to either limit is a change to the notice's words.
    expect(shelfLimit('MAX_STORED_REPLAYS')).toBe('500');
    expect(copy()).toContain('newest 500 replays');
    expect(shelfLimit('MAX_STORED_BYTES')).toBe('256 * 1024 * 1024');
    expect(copy()).toContain('256 MB');
  });

  it('keeps em dashes out of its copy, as the guide did', () => {
    expect(copy()).not.toContain('—');
  });
});
