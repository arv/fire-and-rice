// The art a production build carries, in synty/built and committed in the
// art's own repository (synty.lock.json, tools/art/fetchArt.mjs): one file for
// each part, named by the hash of its own bytes (build/shipArtPlugin.ts).
//
//   node tools/art/shipArt.mjs            is the committed art whole? (`pnpm build`)
//   node tools/art/shipArt.mjs --make     makes it anew from these sources
//   node tools/art/shipArt.mjs --remake   is it what these sources make?
//
// Making needs a canvas: it starts a dev server of its own and has a headless
// Chrome assemble the art there (CHROME=/path/to/chrome to name the browser),
// its canvases drawn on the processor so that a Mac makes what CI makes.
//
// With nothing asked, it reads the folder and makes nothing: every part there
// once, under the name of its bytes. That is all a builder with no Chrome
// (Railway's) can know, and all a build needs.
//
// `--remake` is how it is known that the committed art is the art of these
// sources: it makes the art again, leaving synty/built alone, and says whether
// the files come out under the committed names, which is to say with the same
// bytes. CI runs it. The same sources make the same files every time, so a
// change that leaves the art as it was needs no art committed with it. The
// pieces are handed over in a shuffled order as it makes, since it was their
// order of arriving that once decided the bytes.
import {execFileSync, spawn} from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {createServer} from 'vite';
import {compressArt} from '../../build/compressArt.ts';
import {
  builtFolder,
  committedArt,
  PARTS,
  rawArt,
} from '../../build/shipArtPlugin.ts';

const root = join(import.meta.dirname, '../..');
const folder = builtFolder(root);
const make = process.argv.includes('--make');
const remake = process.argv.includes('--remake');

const committed = committedArt(root);
if (!make) {
  if (committed.wrong.length > 0) {
    console.error(
      `The art in synty/built is not whole: ${committed.wrong.join('; ')}.\n` +
        'Run `node tools/art/shipArt.mjs --make` where there is a Chrome, ' +
        'commit synty/built in the art repository, and name that commit in synty.lock.json.',
    );
    process.exit(1);
  }
  console.log(
    'The art in synty/built is whole, each file the bytes it is named for.',
  );
  // A clone can be at another commit than the one this checkout is built
  // with elsewhere; fetched art has no `.git` and is that commit.
  const clone = dirname(folder);
  if (existsSync(join(clone, '.git'))) {
    const {commit} = JSON.parse(
      readFileSync(join(root, 'synty.lock.json'), 'utf8'),
    );
    const head = execFileSync('git', ['-C', clone, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    if (head !== commit) {
      console.warn(
        `Mind: ${clone} is at ${head.slice(0, 12)}, and synty.lock.json ` +
          `names ${commit.slice(0, 12)}, which is what CI and Railway build with.`,
      );
    }
  }
  if (!remake) process.exit(0);
}

const raw = rawArt(root);
// What a making of these sources left is the making: only a check asks again.
if (remake || !existsSync(raw.pack) || !existsSync(raw.atlas)) {
  await assemble(remake);
}

if (make) {
  console.log('Compressing the art...');
  const before = existsSync(folder) ? readdirSync(folder) : [];
  const names = await compressArt(raw, folder);
  const kept = Object.values(names);
  for (const name of readdirSync(folder)) {
    if (/\.(bin|tmp)$/.test(name) && !kept.includes(name)) {
      unlinkSync(join(folder, name));
    }
  }
  // A file that was there under this name was these bytes, or the name lied.
  const same = PARTS.filter(part => before.includes(names[part]));
  console.log(
    same.length === PARTS.length
      ? 'Made anew, it is the art that was there, byte for byte.'
      : `Made anew: ${PARTS.filter(part => !same.includes(part)).join(', ')} ` +
          `${same.length ? `changed; ${same.join(', ')} did not` : 'changed'}. ` +
          'Now commit synty/built in the art repository, and name that commit in synty.lock.json.',
  );
  process.exit(0);
}

console.log('Compressing what was made...');
const again = mkdtempSync(join(tmpdir(), 'serf-remade-art-'));
const names = await compressArt(raw, again);
rmSync(again, {recursive: true, force: true});
const other = PARTS.filter(part => names[part] !== committed.names[part]);
if (other.length > 0) {
  console.error(
    'Made again, the art of these sources is not the art in synty/built:\n' +
      other
        .map(part => `  ${committed.names[part]} came out as ${names[part]}\n`)
        .join('') +
      'Run `node tools/art/shipArt.mjs --make`, commit synty/built in the art repository, and name that commit in synty.lock.json. If that ' +
      'changes nothing, the making does not give the same files each time.',
  );
  process.exit(1);
}
console.log('Made again, it is the committed art byte for byte.');
process.exit(0);

/** Has a headless Chrome assemble the art, which the dev server keeps as the
 * raw two files. With `shuffled`, every piece is handed to the one who asked
 * for it a random while after it came, so that no two makings get their pieces
 * in the same order. */
async function assemble(shuffled) {
  const browser = [
    process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find(path => path && existsSync(path));
  if (!browser) {
    console.error(
      'Making the art needs Chrome: set CHROME to its path, or run this where ' +
        'there is one.',
    );
    process.exit(1);
  }
  /** Runs in the page. */
  const shufflePieces = async () => {
    const {ArtLibrary} = await import('/tools/art/lib/artLibrary.ts');
    const {piece} = ArtLibrary.prototype;
    ArtLibrary.prototype.piece = async function (name) {
      const made = await piece.call(this, name);
      await new Promise(done => setTimeout(done, Math.random() * 30));
      return made;
    };
  };
  const makeArt =
    "import('/src/render/art/loadArt.ts').then(m => m.makeShippedArt())";

  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const server = await createServer({
    root,
    logLevel: 'warn',
    server: {port: 5230, host: '127.0.0.1', hmr: false, watch: null},
  });
  await server.listen();
  const {port} = server.httpServer.address();
  const profile = mkdtempSync(join(tmpdir(), 'serf-ship-art-'));
  const chrome = spawn(
    browser,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      // Every 2D canvas drawn on the processor, as a runner with no GPU
      // draws them. Drawn on a GPU, the thatch's strokes and the painted
      // textures scaled up to the atlas came out other bytes (a Mac's,
      // 2026-12-08), and the atlas with them.
      '--disable-accelerated-2d-canvas',
      ...(process.env.CI ? ['--no-sandbox'] : []),
      'about:blank',
    ],
    {stdio: 'ignore'},
  );
  let failed = null;
  try {
    console.log('Making the art...');
    let tab;
    for (let i = 0; i < 150 && !tab; i++) {
      await sleep(200);
      try {
        const [at] = readFileSync(
          join(profile, 'DevToolsActivePort'),
          'utf8',
        ).split('\n');
        const tabs = await (await fetch(`http://127.0.0.1:${at}/json`)).json();
        tab = tabs.find(t => t.type === 'page');
      } catch {
        // Not listening yet.
      }
    }
    if (!tab) throw new Error('Chrome did not start');
    const socket = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((done, fail) => {
      socket.onopen = done;
      socket.onerror = () => fail(new Error('Chrome did not answer'));
    });
    let last = 0;
    const waiting = new Map();
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      waiting.get(message.id)?.(message);
    };
    const send = (method, params) =>
      new Promise(done => {
        waiting.set(++last, done);
        socket.send(JSON.stringify({id: last, method, params}));
      });
    // A page of this origin with nothing of the game on it.
    await send('Page.navigate', {url: `http://127.0.0.1:${port}/icon-192.png`});
    await sleep(1000);
    const start = Date.now();
    const answer = await send('Runtime.evaluate', {
      expression: shuffled
        ? `(${String(shufflePieces)})().then(() => ${makeArt})`
        : makeArt,
      awaitPromise: true,
      returnByValue: true,
    });
    const {exceptionDetails, result} = answer.result;
    if (exceptionDetails) {
      throw new Error(
        exceptionDetails.exception?.description ?? exceptionDetails.text,
      );
    }
    console.log(
      `Made ${(result.value / 1048576).toFixed(0)} MB of art in ${((Date.now() - start) / 1000).toFixed(0)} s.`,
    );
  } catch (error) {
    failed = error;
  } finally {
    chrome.kill();
    await server.close();
    await sleep(500);
    rmSync(profile, {recursive: true, force: true, maxRetries: 5});
  }
  if (failed) {
    console.error(failed);
    process.exit(1);
  }
}
