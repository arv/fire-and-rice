// Puts this checkout's build on Railway: project `serf`, environment
// `sengoku`, service `fire-and-rice` (https://fire-and-rice-sengoku.up.railway.app).
//
// Railway cannot build this game itself: the history must stay out of the
// public repo its other environments build from, and making the art needs a
// Chrome with a canvas. So the build is made here, and what Railway gets is a
// bundle of the finished `dist`, the server and the sources the server
// imports. The one process serves the game and runs the multiplayer rooms;
// rooms are kept on the service's volume at /data.
//
//   node tools/deploy/sengoku.mjs         makes .cache/deploy and stops
//   node tools/deploy/sengoku.mjs --go    makes it and uploads it
//
// Run `pnpm build` first. The first upload from a machine needs, once, in
// .cache/deploy: `railway link -p serf -e sengoku -s fire-and-rice`.
import {execFileSync} from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {join} from 'node:path';

const root = join(import.meta.dirname, '../..');
const out = join(root, '.cache/deploy');

if (!existsSync(join(root, 'dist/index.html'))) {
  console.error('There is no build to send: run `pnpm build` first.');
  process.exit(1);
}

const git = (...args) =>
  execFileSync('git', args, {cwd: root, encoding: 'utf8'}).trim();
const commit = git('rev-parse', '--short', 'HEAD');
const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';

mkdirSync(join(out, 'server'), {recursive: true});
// Only what this script puts there is replaced: Railway's link to the
// service lives outside the folder, by its path.
for (const made of ['dist', 'src', 'server/src']) {
  rmSync(join(out, made), {recursive: true, force: true});
}
cpSync(join(root, 'dist'), join(out, 'dist'), {recursive: true});
// Without the tests: the server runs none, and a copy of them under .cache
// would be found and run by this checkout's own vitest.
const sources = {recursive: true, filter: from => !from.endsWith('.test.ts')};
cpSync(join(root, 'src'), join(out, 'src'), sources);
cpSync(join(root, 'server/src'), join(out, 'server/src'), sources);
// The workspace file keeps the server's install its own, here as in the repo.
for (const file of ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']) {
  cpSync(join(root, 'server', file), join(out, 'server', file));
}

const {packageManager} = JSON.parse(
  readFileSync(join(root, 'package.json'), 'utf8'),
);
writeFileSync(
  join(out, 'package.json'),
  JSON.stringify(
    {
      name: 'fire-and-rice-deploy',
      private: true,
      type: 'module',
      engines: {node: '>=24'},
      packageManager,
      // Railway's builder reads these two: there is nothing to build, only
      // the server's two packages to install.
      scripts: {
        build: 'pnpm --dir server install --frozen-lockfile --prod',
        start: 'node server/src/index.ts',
      },
    },
    null,
    2,
  ) + '\n',
);
writeFileSync(join(out, '.railwayignore'), 'server/node_modules\n');

const what = `Fire and Rice ${commit}${dirty ? ' with local changes' : ''}, built locally`;
console.log(`Made ${out} (${what}).`);

if (!process.argv.includes('--go')) {
  console.log('Not uploaded: pass --go to put it on Railway.');
  process.exit(0);
}
execFileSync(
  'railway',
  // --no-gitignore: the bundle sits under this checkout, whose .gitignore
  // leaves `dist/` out; an upload without it serves a 404.
  [
    'up',
    '--ci',
    '--no-gitignore',
    '-e',
    'sengoku',
    '-s',
    'fire-and-rice',
    '-m',
    what,
  ],
  {cwd: out, stdio: 'inherit'},
);
