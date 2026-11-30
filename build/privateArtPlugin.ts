/**
 * Serves the licensed Synty art, and the animals beside it, from a private
 * folder outside every git checkout: only from the dev server, and only to
 * this machine. Nothing here is part of a build, and a build that has no art
 * draws the stand-in shapes (docs/rebuild/asset-licence.md).
 *
 * SERF_ART_DIR moves the art folder (default ~/Documents/serf-art/glb), and
 * SERF_ANIMALS_DIR the animals' (default
 * ~/Documents/serf-art/quaternius-animals-all).
 */
import {createReadStream, realpathSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {extname, join, resolve, sep} from 'node:path';
import type {Plugin} from 'vite';

const TYPES: Record<string, string> = {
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

function folder(variable: string, fallback: string): string {
  return resolve(
    process.env[variable] ?? join(homedir(), 'Documents/serf-art', fallback),
  );
}

/** The art under `/art/` and the animals under `/animals/`. */
export function privateArtPlugins(): Plugin[] {
  return [
    privateFolder('/art', folder('SERF_ART_DIR', 'glb')),
    privateFolder(
      '/animals',
      folder('SERF_ANIMALS_DIR', 'quaternius-animals-all'),
    ),
  ];
}
