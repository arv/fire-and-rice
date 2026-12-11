/**
 * The assembled art, kept between visits (docs/rebuild/art.md, "The pack").
 *
 * Assembling the art from the Synty pieces takes seconds in the browser. The
 * result (merged geometry, baked animation, the texture array) is plain
 * numbers, so the first page that makes it sends it here and every later
 * start reads it back instead. Only from the dev server, only to this
 * machine, and written under `.cache/art-pack/`, which git ignores: the files
 * hold licensed art and are never committed.
 *
 * The name of a pack is a hash of every source that went into it: the kits,
 * the recipes and designs they import, the pack's manifest and materials. A
 * changed design is a new name, so there is nothing stale to show, and the
 * page that finds none builds its own and sends it.
 */
import {createHash} from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin} from 'vite';
import {artHome, isLoopback} from './privateArtPlugin.ts';

/** Bumped when the pack's layout changes (src/render/art/pack.ts). */
export const PACK_FORMAT = 1;

/** The modules whose imports, followed, are what the art is made from. */
const ENTRIES = [
  'src/render/art/buildingKit.ts',
  'src/render/art/unitKit.ts',
  'src/render/art/goodsKit.ts',
  'src/render/art/landscapeKit.ts',
  'src/render/art/pack.ts',
];

/** Largest pack taken, in bytes: a guard, not a budget. */
const MAX_BYTES = 1.5 * 1024 ** 3;

const IMPORT =
  /(?:^|\n)\s*(?:import|export)\s[^'"`;]*?from\s*['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)|(?:^|\n)\s*import\s*['"](\.[^'"]+)['"]/g;

/** A file brought in by its address, Vite's \`new URL(path, import.meta.url)\`:
 * the models made in Blender come in by it. */
const BY_ADDRESS =
  /new URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g;

/** Vite's way to import every file of a folder: the designs come in by it. */
const GLOB = /import\.meta\.glob\(\s*['"](\.[^'"*]*)\*(\.tsx?)['"]/g;

/** The files a glob names, in a fixed order; tests are not imported. */
function resolveGlob(from: string, path: string, ending: string): string[] {
  const folder = resolve(dirname(from), path);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter(name => name.endsWith(ending) && !name.includes('.test.'))
    .sort()
    .map(name => join(folder, name));
}

function resolveImport(from: string, spec: string): string | undefined {
  const base = resolve(dirname(from), spec);
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
  ]) {
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) return candidate;
  }
  return undefined;
}

/** Every source file the entries lead to, in a fixed order. */
export function sourcesOf(root: string, entries = ENTRIES): string[] {
  const seen = new Set<string>();
  const walk = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) return;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(IMPORT)) {
      const spec = match[1] ?? match[2] ?? match[3]!;
      const target = resolveImport(file, spec);
      if (target) walk(target);
    }
    // Its bytes are part of the art.
    for (const match of text.matchAll(BY_ADDRESS)) {
      const target = resolve(dirname(file), match[1]!);
      if (existsSync(target)) walk(target);
    }
    for (const match of text.matchAll(GLOB)) {
      for (const target of resolveGlob(file, match[1]!, match[2]!))
        walk(target);
    }
  };
  for (const entry of entries) walk(join(root, entry));
  return [...seen].sort();
}

/**
 * The key of the pack for the checkout at `root`: what it is made from, in a
 * hash. `art` is the folder of the pieces.
 */
export function packKey(root: string, art: string, entries = ENTRIES): string {
  const hash = createHash('sha256');
  hash.update(`format ${PACK_FORMAT}\n`);
  for (const file of sourcesOf(root, entries)) {
    // The same name however `root` is spelled: with a slash on its end or
    // without, a script and the plugins must come to one key.
    hash.update(`${relative(root, file)}\n`);
    hash.update(readFileSync(file));
  }
  for (const data of ['manifest.json', 'textures/materials.json']) {
    hash.update(readFileSync(join(art, data)));
  }
  // The textures themselves: their names and sizes tell a changed file.
  const textures = join(art, 'textures');
  for (const name of readdirSync(textures).sort()) {
    hash.update(`${name} ${statSync(join(textures, name)).size}\n`);
  }
  // Which three.js built the geometry and its shaders' inputs.
  hash.update(
    readFileSync(join(root, 'node_modules/three/package.json'), 'utf8'),
  );
  return hash.digest('hex').slice(0, 24);
}

/** Where the packs live for the checkout at `root`. */
export function packFolder(root: string): string {
  return join(root, '.cache', 'art-pack');
}

/** The packs of other keys are of designs that no longer stand: dropped. */
export function pruneOthers(folder: string, keep: string): void {
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder)) {
    if (/\.(pack|atlas|tmp)$/.test(name) && !name.startsWith(`${keep}.`)) {
      try {
        unlinkSync(join(folder, name));
      } catch {
        // Gone already, or held by a reader: the next save tries again.
      }
    }
  }
}

export function artPackPlugin(): Plugin {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const folder = packFolder(root);
  const art = resolve(
    process.env['SERF_ART_DIR'] ?? join(artHome(root), 'glb'),
  );
  /** The key is recomputed when a source changed, which a stat of each file
   * tells without reading it. */
  let cached: {key: string; stamp: string} | undefined;
  const current = (): string => {
    const stamp = sourcesOf(root)
      .map(f => `${f}:${statSync(f).mtimeMs}`)
      .join('|');
    if (cached?.stamp !== stamp) cached = {key: packKey(root, art), stamp};
    return cached.key;
  };
  return {
    name: 'serf-art-pack',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/artpack', (req, res) => {
        const refuse = (status: number, key?: string): void => {
          res.statusCode = status;
          if (key) res.setHeader('X-Art-Key', key);
          res.setHeader('Cache-Control', 'no-store');
          res.end();
        };
        if (!isLoopback(req.socket.remoteAddress)) return refuse(403);
        try {
          const key = current();
          // The pack, and beside it the atlas's pixels: a file of their own
          // that a page asks for in the same breath, and which is saved
          // first, so that a pack that is there is a whole one.
          const pathname = new URL(req.url ?? '/', 'http://x').pathname;
          const part = pathname.endsWith('.atlas') ? 'atlas' : 'pack';
          // `ship` is the one a production build carries (shipArtPlugin.ts).
          const set = pathname.startsWith('/ship') ? `${key}.ship` : key;
          const file = join(folder, `${set}.${part}`);
          if (req.method === 'GET') {
            if (!existsSync(file) || !existsSync(join(folder, `${set}.pack`))) {
              return refuse(404, key);
            }
            res.setHeader('Content-Type', 'application/octet-stream');
            res.setHeader('X-Art-Key', key);
            // The name is the content's hash, so a copy may be kept for good.
            res.setHeader(
              'Cache-Control',
              'private, max-age=31536000, immutable',
            );
            res.setHeader('Content-Length', statSync(file).size);
            createReadStream(file).pipe(res);
            return;
          }
          if (req.method === 'PUT') {
            // Only what the current sources make: a tab left on an older
            // design cannot put its art in the place of the new one's.
            if (
              new URL(req.url ?? '/', 'http://x').searchParams.get('key') !==
              key
            ) {
              return refuse(409, key);
            }
            const chunks: Buffer[] = [];
            let size = 0;
            req.on('data', (chunk: Buffer) => {
              size += chunk.length;
              if (size > MAX_BYTES) req.destroy();
              else chunks.push(chunk);
            });
            req.on('end', () => {
              mkdirSync(folder, {recursive: true});
              const temp = join(folder, `${set}.${part}.${process.pid}.tmp`);
              writeFileSync(temp, Buffer.concat(chunks));
              renameSync(temp, file);
              if (part === 'pack') pruneOthers(folder, key);
              res.statusCode = 204;
              res.end();
            });
            return;
          }
          refuse(405);
        } catch (error) {
          server.config.logger.warn(`[art-pack] ${String(error)}`);
          refuse(500);
        }
      });
    },
  };
}
