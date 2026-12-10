import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {packKey, sourcesOf} from './artPackPlugin.ts';

describe('the art pack key', () => {
  let root = '';
  let art = '';
  const write = (path: string, text: string): void => {
    mkdirSync(join(root, path, '..'), {recursive: true});
    writeFileSync(join(root, path), text);
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'art-pack-'));
    art = join(root, 'art');
    mkdirSync(join(art, 'textures'), {recursive: true});
    writeFileSync(join(art, 'manifest.json'), '{}');
    writeFileSync(join(art, 'textures', 'materials.json'), '{}');
    writeFileSync(join(art, 'textures', 'T_One.png'), 'one');
    write('node_modules/three/package.json', '{"version":"1"}');
    write(
      'src/kit.ts',
      "import {design} from './design.ts';\nexport const k = design;\n",
    );
    write('src/design.ts', 'export const design = 1;\n');
    write('src/unrelated.ts', 'export const other = 1;\n');
  });
  afterAll(() => rmSync(root, {recursive: true, force: true}));

  const key = (): string => packKey(root, art, ['src/kit.ts']);

  it('follows imports, and only imports', () => {
    const files = sourcesOf(root, ['src/kit.ts']).map(f =>
      f.slice(root.length),
    );
    expect(files).toEqual(['/src/design.ts', '/src/kit.ts']);
  });

  it('changes when a design the kit imports changes, and not for other files', () => {
    const before = key();
    write('src/unrelated.ts', 'export const other = 2;\n');
    expect(key()).toBe(before);
    write('src/design.ts', 'export const design = 2;\n');
    expect(key()).not.toBe(before);
  });

  it('changes when a model the kit imports by its address changes', () => {
    write(
      'src/kit.ts',
      "import {design} from './design.ts';\nconst bow = new URL('./bow.glb', import.meta.url).href;\nexport const k = [design, bow];\n",
    );
    write('src/bow.glb', 'glTF one');
    expect(
      sourcesOf(root, ['src/kit.ts']).map(f => f.slice(root.length)),
    ).toEqual(['/src/bow.glb', '/src/design.ts', '/src/kit.ts']);
    const before = key();
    write('src/bow.glb', 'glTF two');
    expect(key()).not.toBe(before);
  });

  it('changes with the pack of pieces: a manifest, a texture of another size', () => {
    const before = key();
    writeFileSync(join(art, 'textures', 'T_One.png'), 'one, but longer');
    expect(key()).not.toBe(before);
    const mid = key();
    writeFileSync(join(art, 'manifest.json'), '{"a":1}');
    expect(key()).not.toBe(mid);
  });
});

const ROOT = join(import.meta.dirname, '..');

describe('the real art', () => {
  it('has every building and unit design, which come in by a glob', () => {
    const files = new Set(sourcesOf(ROOT));
    for (const folder of ['buildings', 'units']) {
      const designs = readdirSync(join(ROOT, 'tools/art/designs', folder));
      expect(designs.length).toBeGreaterThan(0);
      for (const name of designs) {
        expect(files).toContain(join(ROOT, 'tools/art/designs', folder, name));
      }
    }
  });

  it('has the models made in Blender', () => {
    const files = sourcesOf(ROOT).map(f => f.slice(ROOT.length));
    expect(files).toContain('/tools/art/models/yumi.glb');
    expect(files).toContain('/tools/art/models/ya.glb');
  });

  it('has the designs and recipes among its sources', () => {
    const root = ROOT;
    const files = sourcesOf(root).map(f => f.slice(root.length));
    expect(files).toContain('/src/render/art/buildingKit.ts');
    expect(files).toContain('/tools/art/recipes/buildings.ts');
    expect(files.some(f => f.startsWith('/tools/art/designs/buildings/'))).toBe(
      true,
    );
    // The layers draw the art; they are not what it is made of.
    expect(files).not.toContain('/src/render/art/buildingLayer.ts');
  });
});
