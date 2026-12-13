// Puts this checkout's build on Cloudflare: the Worker `fire-and-rice`
// (server/cloudflare.config.ts), serving `dist` as static assets, with the
// multiplayer relay in its lobby and room Durable Objects.
//
// As with Railway (sengoku.mjs), the game is built here, not by Cloudflare:
// making the art needs a Chrome with a canvas. cf uploads `dist` as it is
// and bundles the Worker from the server's sources.
//
//   node tools/deploy/cloudflare.mjs         checks the bundle, uploads nothing
//   node tools/deploy/cloudflare.mjs --go    deploys it
//
// Run `pnpm build` first. The first deploy from a machine needs, once,
// `pnpm --dir server exec cf auth login`. CI deploys every push to main
// that passes (.github/workflows/ci.yml) with an API token instead.
//
// A deploy first applies the accounts database's new migrations
// (server/migrate.mjs), so the Worker never goes up ahead of its tables.
// Migrations only ever add, so the Worker still running meanwhile is
// unharmed.
//
// A deploy resets every running room object. Each one comes back from its
// last snapshot (at most ten seconds old) and its players reconnect on their
// own; see server/worker/roomObject.ts.
import {execFileSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {migrate} from '../../server/migrate.mjs';

const root = join(import.meta.dirname, '../..');

if (!existsSync(join(root, 'dist/index.html'))) {
  console.error('There is no build to send: run `pnpm build` first.');
  process.exit(1);
}

const git = (...args) =>
  execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
const commit = git('rev-parse', '--short', 'HEAD');
const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
const what = `Fire and Rice ${commit}${dirty ? ' with local changes' : ''}, built ${process.env.CI ? 'by CI' : 'locally'}`;

const go = process.argv.includes('--go');
if (go) migrate();
execFileSync(
  'pnpm',
  ['exec', 'cf', 'deploy', ...(go ? ['--message', what] : ['--dry-run'])],
  {cwd: join(root, 'server'), stdio: 'inherit'},
);
console.log(
  go ? `Deployed ${what}.` : `Checked ${what}: pass --go to deploy it.`,
);
