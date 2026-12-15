/**
 * Fire and Rice on Cloudflare: one Worker that serves the built game as
 * static files, runs the relay in two kinds of Durable Object and keeps the
 * accounts in D1 (see worker/index.ts). The game is built to ../dist
 * (wrangler.config.ts); cf still bundles the Worker with Wrangler.
 */
import {bindings, defineConfig, exports, triggers} from 'cf/config';
// The accounts database: its id is read here and by migrate.mjs.
import database from './database.json' with {type: 'json'};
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
    // Left unset, a deploy turns Preview URLs on with workers.dev, and the next
    // one then refuses to overwrite them as a dashboard change. Off: previews
    // would share the live database and objects, and Durable Object Workers
    // get none anyway.
    previewUrls: false,
    assets: {
      notFoundHandling: 'single-page-application',
      // Every request, files of the game included, so that workers.dev can
      // send each one on to fireandrice.app (worker/index.ts): the session
      // cookie belongs to one host. The game's files go on to ASSETS, which
      // still applies _headers and the single-page fallback.
      runWorkerFirst: true,
    },
    env: {
      ASSETS: bindings.assets(),
      // Accounts, names, sessions, settings and campaign progress
      // (migrations/). The deploy (tools/deploy/cloudflare.mjs) applies the
      // migrations first, with migrate.mjs; `pnpm db:local` does the same
      // for cf dev. Bound by id alone: Cloudflare does not report a
      // binding's database name back, so a name here reads as a dashboard
      // change at every deploy after the first, which then aborts.
      DB: bindings.d1({id: database.id}),
      // The Google Cloud OAuth client ("Web application") that signs players
      // in. The ID is public; the secret is set with
      // `cf workers secrets put GOOGLE_CLIENT_SECRET` (or .dev.vars for cf dev).
      GOOGLE_CLIENT_ID: bindings.text(
        '47730814036-lmuth9vcrctvqs5sk3f5cqqvtr5gr4vr.apps.googleusercontent.com',
      ),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      // GET /api/names/:name and name changes, per account.
      NAME_LIMIT: bindings.rateLimit({
        namespace: '1001',
        simple: {limit: 20, period: 10},
      }),
      // Saved games and replays of signed-in players, at
      // u/<userId>/<kind>/<fileId> (worker/fileRoutes.ts), and the anonymous
      // replay shelf, at shelf/<id> (worker/replayShelf.ts). Made by hand
      // once: `cf r2 buckets create --name fire-and-rice-files` (see
      // README.md). Bound by its name, which is an R2 bucket's only id and
      // which Cloudflare reports back; no jurisdiction, as the bucket has
      // none.
      FILES: bindings.r2({name: 'fire-and-rice-files'}),
      // Reading the anonymous replay shelf wants `?key=` to match this
      // (worker/replayShelf.ts): its summaries say where players played.
      // A declared secret, so cf deploys only once it is set:
      // `cf workers secrets update REPLAY_KEY --worker fire-and-rice`.
      REPLAY_KEY: bindings.secret(),
      // PUT /api/files/:kind/:id, per account: tiny files cannot fill D1.
      UPLOAD_LIMIT: bindings.rateLimit({
        namespace: '1002',
        simple: {limit: 30, period: 60},
      }),
    },
    // The cleanup pass of the file routes (worker/fileCleanup.ts), hourly.
    triggers: [triggers.scheduled({schedule: '17 * * * *'})],
    // Reached through `exports` from cloudflare:workers, not env bindings.
    exports: {
      LobbyObject: exports.durableObject({storage: 'sqlite'}),
      RoomObject: exports.durableObject({storage: 'sqlite'}),
    },
  },
});
