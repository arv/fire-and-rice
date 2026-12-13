// One share of `pnpm oracles`, so CI can judge the mutants on several
// runners at once (.github/workflows/ci.yml).
//
//   node tools/oracles/shard.mjs 2/3 [more oracle-gaps options]
//
// Every share runs the gap check exactly as `pnpm oracles` does: the same
// sources, seed and config, read from package.json. Only `--only` differs,
// so each mutant is judged as it is in the whole run. Splitting by `--source`
// instead would be faster still, but a mutant's verdict depends on which
// sources are checked with it: run alone, schema.ts loses the gaps the whole
// run reports.
//
// A mutant's id is its source below src/ and its number in that source,
// counted from 1 (`sim/schema.ts:M35`). Share k of n asks for the numbers k,
// k + n, k + 2n, … up to LIMIT in every source; the gap check passes over a
// number its source does not have. So that no source outgrows the limit
// unseen, a share whose judged numbers come within n of LIMIT fails.
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readdirSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const LIMIT = 1000;

const root = join(import.meta.dirname, '../..');
const [spec, ...extra] = process.argv.slice(2);
const [k, n] = (spec ?? '').split('/').map(Number);
if (!(Number.isInteger(k) && Number.isInteger(n) && k >= 1 && k <= n)) {
  console.error('Name the share as k/n, such as 2/3.');
  process.exit(2);
}

const script = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  .scripts.oracles;
const [bin, ...args] = script.split(/\s+/);
const sources = args[args.indexOf('--source') + 1].split(',');
// The share picks the mutants itself, from package.json's sources. Authored
// mutants are named by their own ids, which a share would leave out.
const taken = extra.find(arg => /^--(source|only)(=|$)/.test(arg));
if (taken) {
  console.error(`A share picks its own mutants: drop ${taken}.`);
  process.exit(2);
}
if ([...args, ...extra].some(arg => /^--mutants(=|$)/.test(arg))) {
  console.error('Shares judge numbered mutants only: name authored ones too.');
  process.exit(2);
}

const only = [];
for (const source of sources) {
  const label = source.replace(/^src\//, '');
  for (let number = k; number <= LIMIT; number += n)
    only.push(`${label}:M${number}`);
}

const out = mkdtempSync(join(tmpdir(), `oracles-${k}-of-${n}-`));
const run = spawnSync(
  join(root, 'node_modules/.bin', bin),
  [...args, ...extra, '--only', only.join(','), '--out', out],
  {cwd: root, stdio: 'inherit'},
);
if (run.status !== 0) process.exit(run.status ?? 1);

const found = readdirSync(out, {recursive: true}).find(file =>
  file.endsWith('results.json'),
);
const {results} = JSON.parse(readFileSync(join(out, found), 'utf8'));
const near = results.filter(
  result => Number(/:M(\d+)$/.exec(result.id)?.[1]) > LIMIT - n,
);
console.log(`oracles share ${k}/${n}: ${results.length} mutants judged`);
if (near.length > 0) {
  console.error(
    `${near[0].id} is within ${n} of the limit of ${LIMIT} mutants per source: raise LIMIT in tools/oracles/shard.mjs.`,
  );
  process.exit(1);
}
