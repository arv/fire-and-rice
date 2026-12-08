// Fetches the game's art into synty/ where there is no clone of it: a CI
// runner, Railway's builder. The art is licensed and lives in a private
// repository (docs/rebuild/asset-licence.md); synty.lock.json names that
// repository and the commit of it this checkout is built with.
//
//   node tools/art/fetchArt.mjs             what a build or a test reads: built/,
//                                           ui/ and the pieces' manifest
//   node tools/art/fetchArt.mjs --sources   all of it, to make the art again
//
// ART_TOKEN is a token that may read the art repository's contents. A
// developer clones that repository to synty/ instead, and this leaves a
// synty/ that is already there alone: the checkout's own, or the one a
// worktree reads from its main checkout.
//
// It is fetched to one side and moved to synty/ once it has all come, so that
// a fetch that failed leaves nothing a later one would take for the art.
import {spawn} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {dirname, join} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {artHome} from '../../build/privateArtPlugin.ts';

const root = join(import.meta.dirname, '../..');
const home = join(root, 'synty');
const coming = join(root, '.cache', 'synty-coming');
const {repo, commit} = JSON.parse(
  readFileSync(join(root, 'synty.lock.json'), 'utf8'),
);

const there = artHome(root);
if (existsSync(there)) {
  console.log(`The art is here already, in ${there}: left as it is.`);
  process.exit(0);
}
const token = process.env.ART_TOKEN;
if (!token) {
  console.error(
    `There is no synty/, and no ART_TOKEN to fetch it with: clone ${repo} ` +
      'to synty/, or set ART_TOKEN to a token that may read it.',
  );
  process.exit(1);
}

/** Asks GitHub for a path of the art repository, as the `accept` type. */
async function ask(path, accept) {
  const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': accept,
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} for ${repo}/${path}.`);
  }
  return response;
}

rmSync(coming, {recursive: true, force: true});
mkdirSync(coming, {recursive: true});
if (process.argv.includes('--sources')) {
  const archive = await ask(`tarball/${commit}`, 'application/vnd.github+json');
  const tar = spawn('tar', ['-xz', '--strip-components=1', '-C', coming], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  const done = new Promise((resolve, reject) => {
    tar.on('error', reject);
    tar.on('close', code =>
      code === 0 ? resolve() : reject(new Error(`tar ended with ${code}.`)),
    );
  });
  await pipeline(Readable.fromWeb(archive.body), tar.stdin);
  await done;
} else {
  // The pieces' manifest is small, and a test of the designs reads it.
  for (const path of ['built', 'ui', 'glb/manifest.json']) {
    const listing = await ask(
      `contents/${path}?ref=${commit}`,
      'application/vnd.github+json',
    );
    // A folder is listed as its files, a file as itself.
    for (const {path: at, type} of [await listing.json()].flat()) {
      if (type !== 'file') continue;
      const file = await ask(
        `contents/${at}?ref=${commit}`,
        'application/vnd.github.raw+json',
      );
      mkdirSync(dirname(join(coming, at)), {recursive: true});
      writeFileSync(join(coming, at), await file.bytes());
    }
  }
}
renameSync(coming, home);
console.log(`Fetched the art of ${repo} at ${commit.slice(0, 12)}.`);
