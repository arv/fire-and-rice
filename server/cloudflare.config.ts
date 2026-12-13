/**
 * Fire and Rice on Cloudflare: one Worker that serves the built game as
 * static files and runs the relay in two kinds of Durable Object (see
 * worker/index.ts). The game is built to ../dist (wrangler.config.ts); cf
 * still bundles the Worker with Wrangler.
 */
import {bindings, defineConfig, exports} from 'cf/config';
// Imported, not named by path, so that `exports` and `env` are typed from it.
import * as entrypoint from './worker/index.ts' with {type: 'cf-worker'};

export default defineConfig({
  worker: {
    name: 'fire-and-rice',
    compatibilityDate: '2026-12-01',
    // The room records use Buffer and node:zlib.
    compatibilityFlags: ['nodejs_compat'],
    entrypoint,
    observability: {enabled: true},
    // Named here so each deploy keeps the domain on this Worker. The game finds
    // its relay on whatever host served the page, so no client change follows.
    domains: ['fireandrice.app'],
    // Naming a domain turns workers.dev off by default; keep the old links up.
    workersDev: true,
    assets: {
      notFoundHandling: 'single-page-application',
      // Everything else is a file of the game, served without the Worker.
      runWorkerFirst: ['/relay', '/relay/*', '/health'],
    },
    // For the paths runWorkerFirst sends here that are not the relay's.
    env: {ASSETS: bindings.assets()},
    // Reached through `exports` from cloudflare:workers, not env bindings.
    exports: {
      LobbyObject: exports.durableObject({storage: 'sqlite'}),
      RoomObject: exports.durableObject({storage: 'sqlite'}),
    },
  },
});
