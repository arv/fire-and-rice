/**
 * Serves the licensed Synty art, and the animals beside it, from `synty/`
 * (a clone of the art's private repository, which this one ignores;
 * synty.lock.json): only from the dev server, and only to
 * this machine (docs/rebuild/asset-licence.md). A build carries finished files
 * instead (shipArtPlugin.ts).
 *
 * The interface's own cuts of it (synty/ui, src/ui/uiArt.ts) go the same way.
 *
 * A worktree, which has no `synty/` of its own, reads the main checkout's.
 * SERF_ART_DIR moves the art folder (default synty/glb), and SERF_ANIMALS_DIR
 * the animals' (default synty/animals).
 */
import {
  createReadStream,
  existsSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import {dirname, extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin} from 'vite';

/** Vite's own list of files it never serves, which setting one replaces. */
const VITE_DENY = ['.env', '.env.*', '*.{crt,pem}', '**/.git/**'];

const TYPES: Record<string, string> = {
  '.bin': 'application/octet-stream',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.json': 'application/json',
  '.png': 'image/png',
};

/** Whether a request came from this machine: a dev server started with
 * `--host` must still not hand the art to the network. */
export function isLoopback(address: string | undefined): boolean {
  return (
    address === '::1' ||
    address?.startsWith('127.') === true ||
    address?.startsWith('::ffff:127.') === true
  );
}

function privateFolder(mount: string, dir: string): Plugin {
  return {
    name: `serf-private-art${mount}`,
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(mount, (req, res) => {
        const refuse = (status: number): void => {
          res.statusCode = status;
          res.end();
        };
        if (!isLoopback(req.socket.remoteAddress)) return refuse(403);
        try {
          const path = decodeURIComponent(
            new URL(req.url ?? '/', 'http://localhost').pathname,
          );
          const file = realpathSync(join(dir, path));
          const type = TYPES[extname(file)];
          // No listings, nothing outside the folder, no other file types.
          if (!type || !file.startsWith(realpathSync(dir) + sep)) {
            return refuse(404);
          }
          if (!statSync(file).isFile()) return refuse(404);
          res.setHeader('Content-Type', type);
          res.setHeader('Cache-Control', 'no-store');
          createReadStream(file).pipe(res);
        } catch {
          refuse(404);
        }
      });
    },
  };
}

/** The `synty/` folder for the checkout at `root`: its own, or, from a git
 * worktree without one, the main checkout's. */
export function artHome(root: string): string {
  const own = join(root, 'synty');
  if (existsSync(own)) return own;
  try {
    // In a worktree `.git` is a file that names a folder in the main `.git`,
    // and `commondir` in there leads back to the main `.git` itself.
    const pointer = /^gitdir: (.+)$/m.exec(
      readFileSync(join(root, '.git'), 'utf8'),
    );
    if (!pointer) return own;
    const gitDir = resolve(root, pointer[1]!.trim());
    const common = readFileSync(join(gitDir, 'commondir'), 'utf8').trim();
    return join(dirname(resolve(gitDir, common)), 'synty');
  } catch {
    // `.git` is a folder, or there is none.
    return own;
  }
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function folder(variable: string, fallback: string): string {
  return resolve(process.env[variable] ?? join(artHome(ROOT), fallback));
}

/** The folder is inside the project, where Vite would serve its files by their
 * paths to anyone who can reach the server. Only the routes below may. */
function denyByPath(): Plugin {
  return {
    name: 'serf-private-art-deny',
    apply: 'serve',
    config: () => ({server: {fs: {deny: [...VITE_DENY, '**/synty/**']}}}),
  };
}

/** The interface's own cuts of the art (tools/art/cutUi.py), one packed
 * file that a build carries too (shipArtPlugin.ts). */
export function uiArtFile(root: string): string {
  return join(artHome(root), 'ui', 'ui.bin');
}

/** The art under `/art/`, the animals under `/animals/` and the interface's
 * under `/uiart/`. */
export function privateArtPlugins(): Plugin[] {
  return [
    denyByPath(),
    privateFolder('/art', folder('SERF_ART_DIR', 'glb')),
    privateFolder('/animals', folder('SERF_ANIMALS_DIR', 'animals')),
    privateFolder('/uiart', dirname(uiArtFile(ROOT))),
  ];
}
