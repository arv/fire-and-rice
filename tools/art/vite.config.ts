/**
 * The art preview's own dev server. It serves the licensed Synty art from a
 * private folder outside every git checkout, to this machine only, and only
 * while developing: nothing here is part of a build.
 *
 *   pnpm exec vite --config tools/art/vite.config.ts
 *
 * SERF_ART_DIR moves the art folder (default ~/Documents/serf-art/glb), and
 * SERF_ANIMALS_DIR the animals' (default
 * ~/Documents/serf-art/quaternius-animals-all).
 */
import {createReadStream, realpathSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {Plugin} from 'vite';
import {defineConfig} from 'vite';

const TYPES: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.json': 'application/json',
  '.png': 'image/png',
};

function privateArt(mount: string, dir: string): Plugin {
  return {
    name: `serf-private-art${mount}`,
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(mount, (req, res) => {
        const refuse = (status: number): void => {
          res.statusCode = status;
          res.end();
        };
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

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    privateArt('/art', folder('SERF_ART_DIR', 'glb')),
    privateArt(
      '/animals',
      folder('SERF_ANIMALS_DIR', 'quaternius-animals-all'),
    ),
  ],
  server: {
    host: 'localhost',
    port: process.env.PORT ? Number(process.env.PORT) : 5190,
  },
});
