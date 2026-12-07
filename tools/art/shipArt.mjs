// Makes the art a production build carries, if it is not made yet: starts a dev
// server of its own and has a headless Chrome assemble the art there, as the
// work needs a canvas. `pnpm build` runs it.
//
//   node tools/art/shipArt.mjs     (CHROME=/path/to/chrome to name the browser)
//   node tools/art/shipArt.mjs --check    is the committed art up to date?
//   node tools/art/shipArt.mjs --remake   and is it what these sources make?
import {spawn} from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {createServer} from 'vite';
import {compressArt} from '../../build/compressArt.ts';
import {PARTS, shippedArt} from '../../build/shipArtPlugin.ts';

const root = join(import.meta.dirname, '../..');
const art = shippedArt(root);

// `--check` makes nothing: it says whether what is committed in synty/built
// is the art of these sources, and only that. CI runs it, so that a change to
// the art's sources cannot be merged without the art made from it; a builder
// with no Chrome (Railway's) could not build the merge otherwise.
//
// `--remake` asks more, and needs a Chrome: it makes the art again, leaving
// synty/built alone, and says whether that is the committed art byte for byte.
// The same sources are to make the same files every time; where they do not,
// each making rewrites megabytes that say nothing new, and committed art can
// be checked by nobody. The pieces are handed over in a shuffled order as it
// makes, since it was their order of arriving that once decided the bytes.
const remake = process.argv.includes('--remake');
if (remake || process.argv.includes('--check')) {
  const folder = dirname(art.files.pack);
  const there = existsSync(folder)
    ? readdirSync(folder).filter(name => name.endsWith('.bin'))
    : [];
  const wanted = PARTS.map(part => `${art.key}.${part}.bin`);
  const missing = wanted.filter(name => !there.includes(name));
  const stray = there.filter(name => !wanted.includes(name));
  if (missing.length > 0 || stray.length > 0) {
    console.error(
      `The art committed in synty/built is not the art of these sources (${art.key}).\n` +
        (missing.length ? `  missing: ${missing.join(', ')}\n` : '') +
        (stray.length ? `  of other sources: ${stray.join(', ')}\n` : '') +
        'Run `node tools/art/shipArt.mjs` where there is a Chrome, after formatting, ' +
        'and commit synty/built.',
    );
    process.exit(1);
  }
  console.log(`The committed art is the art of these sources (${art.key}).`);
  if (!remake) process.exit(0);
} else if (PARTS.every(part => existsSync(art.files[part]))) {
  console.log(`The art for this build is made already (${art.key}).`);
  process.exit(0);
}

/** Rewrites and compresses what is assembled, and drops older names' files. */
async function send() {
  console.log('Compressing the art for this build...');
  const start = Date.now();
  const bytes = await compressArt(art);
  const folder = dirname(art.files.pack);
  for (const name of readdirSync(folder)) {
    if (name.endsWith('.bin') && !name.startsWith(`${art.key}.`)) {
      unlinkSync(join(folder, name));
    }
  }
  console.log(
    `Sent as ${(bytes / 1048576).toFixed(1)} MB (${((Date.now() - start) / 1000).toFixed(0)} s).`,
  );
}

if (!remake && existsSync(art.raw.pack) && existsSync(art.raw.atlas)) {
  await send();
  process.exit(0);
}

const browser = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find(path => path && existsSync(path));
if (!browser) {
  console.error(
    `The art committed in synty/built is not the art of these sources (${art.key}), ` +
      'and making it needs Chrome: set CHROME to its path, or run this where ' +
      'there is one and commit what it makes.',
  );
  process.exit(1);
}

/** Runs in the page before a remaking: every piece is handed to the one who
 * asked for it a random while after it came, so no two makings get their
 * pieces in the same order. */
const shufflePieces = async () => {
  const {ArtLibrary} = await import('/tools/art/lib/artLibrary.ts');
  const {piece} = ArtLibrary.prototype;
  ArtLibrary.prototype.piece = async function (name) {
    const made = await piece.call(this, name);
    await new Promise(done => setTimeout(done, Math.random() * 30));
    return made;
  };
};

const make =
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
    ...(process.env.CI ? ['--no-sandbox'] : []),
    'about:blank',
  ],
  {stdio: 'ignore'},
);
let failed = null;
try {
  console.log('Making the art for this build...');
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
    expression: remake
      ? `(${String(shufflePieces)})().then(() => ${make})`
      : make,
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
if (!remake) {
  await send();
  process.exit(0);
}
console.log('Compressing what was made...');
const again = mkdtempSync(join(tmpdir(), 'serf-remade-art-'));
const files = Object.fromEntries(
  PARTS.map(part => [part, join(again, basename(art.files[part]))]),
);
await compressArt({...art, files});
const other = PARTS.filter(
  part => !readFileSync(files[part]).equals(readFileSync(art.files[part])),
);
rmSync(again, {recursive: true, force: true});
if (other.length > 0) {
  console.error(
    `Made again, the art of these sources is other bytes than the art committed ` +
      `in synty/built: ${other.map(part => `${art.key}.${part}.bin`).join(', ')}.\n` +
      'Either the committed files were not made from these sources, or the ' +
      'making does not give the same files each time.',
  );
  process.exit(1);
}
console.log('Made again, it is the committed art byte for byte.');
process.exit(0);
