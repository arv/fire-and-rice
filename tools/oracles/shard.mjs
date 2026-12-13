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
// unseen, a share whose judged numbers come within n of LIMIT fails. So that
// no source goes unjudged because its ids are spelt otherwise, a share that
// judges none of a source's mutants fails too: every owned source has far
// more than n of them.
import {spawnSync} from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, relative, resolve} from 'node:path';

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
// An option's value, given as `--name value` or `--name=value`.
const valueOf = name => {
  const at = args.findIndex(arg => arg === name || arg.startsWith(`${name}=`));
  if (at < 0) return undefined;
  return args[at] === name ? args[at + 1] : args[at].slice(name.length + 1);
};
const named = valueOf('--source');
if (!named) {
  console.error('The oracles script in package.json names no --source.');
  process.exit(2);
}
// Labelled as the gap check labels them: the real path from the package,
// below src/.
const pkg = resolve(root, valueOf('--package') ?? '.');
const labelOf = source => {
  const path = resolve(pkg, source);
  return relative(pkg, existsSync(path) ? realpathSync(path) : path).replace(
    /^src\//,
    '',
  );
};
const labels = named.split(',').map(labelOf);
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
for (const label of labels) {
  for (let number = k; number <= LIMIT; number += n)
    only.push(`${label}:M${number}`);
}

const out = mkdtempSync(join(tmpdir(), `oracles-${k}-of-${n}-`));
const run = spawnSync(
  join(root, 'node_modules/.bin', bin),
  [...args, ...extra, '--only', only.join(','), '--out', out],
  {cwd: root, stdio: 'inherit'},
);
if (run.error) {
  console.error(`${bin} did not start: ${run.error.message}`);
  process.exit(1);
}
if (run.signal) console.error(`${bin} ended by ${run.signal}.`);
if (run.status !== 0) process.exit(run.status ?? 1);

const found = readdirSync(out, {recursive: true}).find(file =>
  file.endsWith('results.json'),
);
if (!found) {
  console.error(`${bin} left no results.json in ${out}.`);
  process.exit(1);
}
const {results} = JSON.parse(readFileSync(join(out, found), 'utf8'));
const near = results.filter(
  result => Number(/:M(\d+)$/.exec(result.id)?.[1]) > LIMIT - n,
);
console.log(`oracles share ${k}/${n}: ${results.length} mutants judged`);
const unjudged = labels.filter(
  label => !results.some(result => result.id.startsWith(`${label}:M`)),
);
if (unjudged.length > 0) {
  console.error(
    `No mutant of ${unjudged.join(', ')} was judged: are their ids still read as <path below src/>:M<n>?`,
  );
  process.exit(1);
}
if (near.length > 0) {
  console.error(
    `${near[0].id} is within ${n} of the limit of ${LIMIT} mutants per source: raise LIMIT in tools/oracles/shard.mjs.`,
  );
  process.exit(1);
}
