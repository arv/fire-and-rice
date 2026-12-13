// Applies the D1 migrations (migrations/) that the accounts database
// (database.json) has not had yet.
//
//   node migrate.mjs           the real database, on Cloudflare
//   node migrate.mjs --local   cf dev's copy (pnpm db:local)
//
// tools/deploy/cloudflare.mjs runs it before every deploy, so the Worker
// never goes up ahead of its tables. Applying is idempotent: cf records
// what ran in the database's d1_migrations table.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';

/** What database.json holds until the real database is made. */
export const PLACEHOLDER_ID = '00000000-0000-4000-8000-000000000000';

export function migrate({local = false} = {}) {
  const here = import.meta.dirname;
  const {id} = JSON.parse(readFileSync(join(here, 'database.json'), 'utf8'));
  if (!local && id === PLACEHOLDER_ID) {
    throw new Error(
      'server/database.json names no real database yet: make one with ' +
        '`pnpm --dir server exec cf d1 create --name fire-and-rice` and put ' +
        'its uuid there.',
    );
  }
  execFileSync(
    'pnpm',
    [
      'exec',
      'cf',
      'd1',
      'migrations',
      'apply',
      id,
      ...(local ? ['--local'] : []),
    ],
    {cwd: here, stdio: 'inherit'},
  );
}

if (process.argv[1] === import.meta.filename) {
  migrate({local: process.argv.includes('--local')});
}
