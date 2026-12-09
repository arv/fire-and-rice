import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';

/**
 * The repository's licensing claims, checked against what it ships. It lives
 * here because every check is a file read, and src's tsconfig keeps node out
 * of the browser tree.
 *
 * The old game's License page also told players that matches are uploaded
 * and what may be done with them. It left with the field guide, and the
 * client does not upload while there is no such page; see
 * docs/rebuild/contracts.md before wiring uploadReplay back in.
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
      'public/fonts/OFL-ZenAntique.txt',
      'public/fonts/OFL-ShipporiMinchoB1.txt',
      'public/fonts/OFL-ZenKakuGothicNew.txt',
    ]) {
      expect(() => read(path)).not.toThrow();
      expect(notice).toContain(path);
    }
  });
});
