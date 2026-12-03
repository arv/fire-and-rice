// Times a PRODUCTION build from opening the page to the live village behind the
// menu, and to a match's first picture, in headless Chrome.
//
//   node tools/perf/prod.mjs <distDir> [options]
//
//   --runs n        visits of each kind (default 3)
//   --kinds list    first,repeat,match,start (default all)
//                     first   a new profile opens the menu
//                     repeat  the same profile, in a new browser, opens it again
//                     match   a new profile opens a match's address
//                     start   the menu is up with its village; Start is pressed
//   --mbit list     download speeds to emulate; 0 is localhost (default 0)
//   --size WxH      window (default 2560x1440)
//   --shot folder   screenshots of the village and the match, from the last run
//   --early ms      and one that long after the page was asked for, with how
//                   much the menu's loading sign showed then
//   --trace file    a DevTools performance trace of the first visit
//   --waterfall     print the requests of the first run of each kind
//   --cpu file      a CPU profile of the page's thread on the first visit
//   --json file     everything, as JSON
//   --server kind   preview (default) or game
//   --port n        for the proxy; the server behind it takes the next one
//
// The build is served by `vite preview`, a plain file server, as the playtest
// build is (--server game: by server/src/index.ts, as it is deployed). A
// proxy in front of it counts the bytes and paces them: DevTools' own
// throttling and its log of requests do not reach what a worker fetches. The
// pace is one budget shared by every response, plus 20 ms before each.
// Spawns its own servers and its own Chrome, and closes only those.
import {execFileSync, spawn} from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {createServer, request} from 'node:http';
import {loadavg, tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const args = process.argv.slice(2);
const option = (name, otherwise) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? otherwise : args.splice(at, 2)[1];
};
const flag = name => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args.splice(at, 1).length > 0;
};
const runs = Number(option('runs', 3));
const kinds = option('kinds', 'first,repeat,match,start').split(',');
const speeds = option('mbit', '0').split(',').map(Number);
const [width, height] = option('size', '2560x1440').split('x').map(Number);
const shots = option('shot');
const early = Number(option('early', 0));
const traceFile = option('trace');
const jsonFile = option('json');
const cpuFile = option('cpu');
const port = Number(option('port', 4318));
const kindOfServer = option('server', 'preview');
const waterfall = flag('waterfall');
const dist = args[0];
if (!dist) {
  console.error('usage: prod.mjs <distDir> [options]');
  process.exit(2);
}
const CHROME =
  process.env.CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const root = join(import.meta.dirname, '../..');
const base = `http://localhost:${port}`;
/** Whether the build says when its textures are whole. */
const after = readdirSync(join(resolve(dist), 'art')).some(n =>
  n.endsWith('.low.bin'),
);
const MATCH = '/?seed=1&size=64&ai=1';

const behind = port + 1;
const server =
  kindOfServer === 'game'
    ? spawn(process.execPath, [join(root, 'server/src/index.ts')], {
        cwd: root,
        env: {...process.env, DIST_DIR: resolve(dist), PORT: String(behind)},
        stdio: ['ignore', 'ignore', 'inherit'],
      })
    : spawn(
        process.execPath,
        [
          join(root, 'node_modules/vite/bin/vite.js'),
          'preview',
          '--outDir',
          resolve(dist),
          '--port',
          String(behind),
          '--strictPort',
        ],
        {cwd: root, stdio: ['ignore', 'ignore', 'inherit']},
      );

/** The speed being emulated, in Mbit/s; 0 for none. */
let speed = 0;
/** When the pipe is next free, for the pace. */
let free = 0;
/** What has gone through since the last `watch`. */
let passed = [];

async function pace(bytes) {
  if (!speed) return;
  const now = performance.now();
  free = Math.max(free, now) + (bytes * 8) / (speed * 1000);
  if (free - now > 1) await sleep(free - now);
}

const proxy = createServer((req, res) => {
  const entry = {url: req.url, start: performance.now(), bytes: 0};
  passed.push(entry);
  const onward = request(
    // `localhost`, as the preview server may listen on ::1 alone.
    {host: 'localhost', port: behind, path: req.url, headers: req.headers},
    async from => {
      if (speed) await sleep(20);
      res.writeHead(from.statusCode, from.headers);
      entry.status = from.statusCode;
      for await (const chunk of from) {
        for (let at = 0; at < chunk.length; at += 16384) {
          const piece = chunk.subarray(at, at + 16384);
          await pace(piece.length);
          entry.bytes += piece.length;
          if (!res.write(piece)) {
            await new Promise(done => {
              res.once('drain', done);
              res.once('close', done);
            });
          }
          if (res.destroyed) return;
        }
      }
      res.end();
      entry.end = performance.now();
    },
  );
  onward.on('error', () => res.destroy());
  onward.end();
});
proxy.listen(port);

function watchNetwork() {
  const list = (passed = []);
  const zero = performance.now();
  return () =>
    list.map(r => ({
      ...r,
      start: Math.round(r.start - zero),
      end: r.end === undefined ? undefined : Math.round(r.end - zero),
    }));
}

async function browser(profile) {
  rmSync(join(profile, 'DevToolsActivePort'), {force: true});
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--use-angle=metal',
      '--enable-gpu-rasterization',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      `--window-size=${width},${height}`,
      '--no-first-run',
      'about:blank',
    ],
    {stdio: 'ignore'},
  );
  const exited = new Promise(done => chrome.on('exit', done));
  const connect = async url => {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });
    let next = 1;
    const pending = new Map();
    const listeners = new Set();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id) {
        pending.get(m.id)?.(m);
        pending.delete(m.id);
      } else for (const l of listeners) l(m);
    };
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const id = next++;
        pending.set(id, m =>
          m.error
            ? rej(new Error(`${method}: ${m.error.message}`))
            : res(m.result),
        );
        ws.send(JSON.stringify({id, method, params}));
      });
    return {send, listeners};
  };
  let at;
  let tab;
  for (let i = 0; i < 600 && !tab; i++) {
    await sleep(100);
    try {
      const [p, path] = readFileSync(
        join(profile, 'DevToolsActivePort'),
        'utf8',
      ).split('\n');
      const tabs = await (await fetch(`http://127.0.0.1:${p}/json`)).json();
      tab = tabs.find(t => t.type === 'page');
      at = `ws://127.0.0.1:${p}${path}`;
    } catch {
      // Not listening yet.
    }
  }
  if (!tab) throw new Error('Chrome did not start');
  const page = await connect(tab.webSocketDebuggerUrl);
  const whole = await connect(at);
  const evaluate = async expression => {
    const r = await page.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, what, ms = 180_000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await evaluate(expression)) return;
      await sleep(100);
    }
    throw new Error(`timeout: ${what}`);
  };
  await page.send('Page.enable');
  /** What the page complained of: WebGL's warnings come this way too. */
  const complaints = [];
  page.listeners.add(({method, params}) => {
    if (method === 'Log.entryAdded') {
      const {level, text} = params.entry;
      if (level === 'warning' || level === 'error') complaints.push(text);
    } else if (method === 'Runtime.consoleAPICalled') {
      if (params.type === 'warning' || params.type === 'error') {
        complaints.push(
          params.args.map(a => a.value ?? a.description).join(' '),
        );
      }
    } else if (method === 'Runtime.exceptionThrown') {
      complaints.push(params.exceptionDetails.exception?.description);
    }
  });
  await page.send('Log.enable');
  await page.send('Runtime.enable');
  await page.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      Object.defineProperty(document, 'hidden', {get: () => false});
      Object.defineProperty(document, 'visibilityState', {get: () => 'visible'});
      // The village is seen from the moment its canvas is lit and a frame
      // has been presented since.
      new MutationObserver((_, o) => {
        if (!document.querySelector('canvas.rehearsal.lit')) return;
        o.disconnect();
        requestAnimationFrame(() => requestAnimationFrame(() =>
          performance.mark('probe:village')));
      }).observe(document, {subtree: true, childList: true, attributes: true});
    `,
  });
  return {
    complaints,
    page,
    evaluate,
    until,
    /** Resident memory of the page's and the GPU's processes, in MB. */
    async memory() {
      const {processInfo} = await whole.send('SystemInfo.getProcessInfo');
      const of = type => {
        const ids = processInfo.filter(p => p.type === type).map(p => p.id);
        if (ids.length === 0) return 0;
        const out = execFileSync('ps', ['-o', 'rss=', '-p', ids.join(',')]);
        return Math.round(
          Math.max(...String(out).trim().split('\n').map(Number)) / 1024,
        );
      };
      return {renderer: of('renderer'), gpu: of('GPU')};
    },
    async close() {
      // Closed properly, so that the disk cache is written.
      await whole.send('Browser.close').catch(() => undefined);
      const forced = setTimeout(() => chrome.kill(), 10_000);
      await exited;
      clearTimeout(forced);
    },
  };
}

const marks = b =>
  b.evaluate(`Object.fromEntries(performance.getEntriesByType('mark')
    .filter(e => /^(serf|probe):/.test(e.name)).reverse()
    .map(e => [e.name.replace('serf:', ''), Math.round(e.startTime)]))`);

async function screenshot(b, name) {
  mkdirSync(shots, {recursive: true});
  const {data} = await b.page.send('Page.captureScreenshot', {format: 'png'});
  writeFileSync(join(shots, `${name}.png`), Buffer.from(data, 'base64'));
}

async function trace(b, run) {
  const events = [];
  const listener = m => {
    if (m.method === 'Tracing.dataCollected') events.push(...m.params.value);
  };
  b.page.listeners.add(listener);
  await b.page.send('Tracing.start', {
    categories:
      'devtools.timeline,blink.user_timing,loading,v8.execute,disabled-by-default-devtools.timeline,toplevel',
    transferMode: 'ReportEvents',
  });
  await run();
  const done = new Promise(res => {
    b.page.listeners.add(m => m.method === 'Tracing.tracingComplete' && res());
  });
  await b.page.send('Tracing.end');
  await done;
  b.page.listeners.delete(listener);
  writeFileSync(traceFile, JSON.stringify({traceEvents: events}));
}

async function visit(kind, mbit, profile, last) {
  const b = await browser(profile);
  try {
    speed = mbit;
    const toMatch = kind === 'match';
    let stop = watchNetwork();
    let waited;
    const load = async () => {
      await b.page.send('Page.navigate', {
        url: base + (toMatch ? MATCH : '/'),
      });
      if (shots && early && last) {
        await sleep(early);
        waited = await b.evaluate(
          `(s => s && !s.hidden ? +getComputedStyle(s).opacity : 0)(
             document.getElementById('village-wait'))`,
        );
        await screenshot(b, `${mbit}-${kind}-early`);
      }
      await b.until(
        toMatch
          ? "performance.getEntriesByName('serf:first-frame').length > 0"
          : "performance.getEntriesByName('probe:village').length > 0",
        toMatch ? 'the match' : 'the village',
      );
    };
    // The most memory the page's and the GPU's processes hold on the way.
    const peak = {renderer: 0, gpu: 0};
    const sample = async () => {
      const now = await b.memory().catch(() => undefined);
      if (!now) return;
      peak.renderer = Math.max(peak.renderer, now.renderer);
      peak.gpu = Math.max(peak.gpu, now.gpu);
    };
    const sampling = setInterval(() => void sample(), 200);
    if (cpuFile && kind === 'first') {
      await b.page.send('Profiler.enable');
      await b.page.send('Profiler.setSamplingInterval', {interval: 200});
      await b.page.send('Profiler.start');
      await load();
      const {profile: sampled} = await b.page.send('Profiler.stop');
      writeFileSync(cpuFile, JSON.stringify(sampled));
    } else if (traceFile && kind === 'first') await trace(b, load);
    else await load();
    if (kind === 'start') {
      await sleep(1500);
      stop = watchNetwork();
      // To a match as a menu's button goes there: in the same document.
      await b.evaluate(
        `performance.clearMarks(); performance.mark('probe:press');
         history.pushState(null, '', '${MATCH}');
         dispatchEvent(new PopStateEvent('popstate')); true`,
      );
      await b.until(
        "performance.getEntriesByName('serf:first-frame').length > 0",
        'the match',
      );
    }
    if (shots && last) {
      // Faded in, and still as first shown where the textures take a while.
      await sleep(800);
      await screenshot(b, `${mbit}-${kind}-first`);
    }
    // A build that shows soft textures first says when they are whole.
    if (
      await b.evaluate(
        "performance.getEntriesByName('serf:art-whole').length > 0 || performance.getEntriesByName('serf:art-pixels').length > 0",
      )
    ) {
      await b
        .until(
          "performance.getEntriesByName('serf:art-sharp').length > 0",
          'sharp textures',
          after ? 60_000 : 0,
        )
        .catch(() => undefined);
    }
    const found = await marks(b);
    const press = found['probe:press'];
    const time =
      kind === 'start'
        ? found['first-frame'] - press
        : kind === 'match'
          ? found['first-frame']
          : found['probe:village'];
    await sleep(2500);
    const requests = stop();
    clearInterval(sampling);
    await sample();
    const memory = await b.memory();
    // Frames drawn in five seconds, once settled.
    const fps =
      kind === 'match' || kind === 'start'
        ? await b.evaluate(`new Promise(done => {
            let n = 0; const t0 = performance.now();
            const f = () => { n++; performance.now() - t0 < 5000
              ? requestAnimationFrame(f)
              : done(+(n / ((performance.now() - t0) / 1000)).toFixed(1)); };
            requestAnimationFrame(f);
          })`)
        : undefined;
    if (shots && last) {
      await sleep(1000);
      await screenshot(b, `${mbit}-${kind}`);
    }
    // Leave time for the cache to take what came.
    await sleep(500);
    // The menu's loading sign, gone again once the village is there.
    const sign = await b.evaluate(
      "document.getElementById('village-wait')?.hidden",
    );
    return {
      time,
      waited,
      signGone: sign,
      sharp: found['art-sharp'],
      peak,
      marks: found,
      sentKb: Math.round(requests.reduce((n, r) => n + r.bytes, 0) / 1024),
      artKb: Math.round(
        requests
          .filter(r => r.url.startsWith('/art/'))
          .reduce((n, r) => n + r.bytes, 0) / 1024,
      ),
      requests,
      memory,
      fps,
      complaints: b.complaints.slice(0, 8),
      load: +loadavg()[0].toFixed(1),
    };
  } finally {
    await b.close();
  }
}

const results = [];
try {
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    if (
      await fetch(base)
        .then(r => r.ok)
        .catch(() => false)
    )
      break;
  }
  for (const mbit of speeds) {
    for (const kind of kinds) {
      const times = [];
      for (let run = 0; run < runs; run++) {
        const profile = mkdtempSync(join(tmpdir(), 'serf-prod-'));
        try {
          if (kind === 'repeat') await visit('first', mbit, profile, false);
          const r = await visit(kind, mbit, profile, run === runs - 1);
          results.push({kind, mbit, ...r});
          times.push(r.time);
          const {requests, marks: m, ...short} = r;
          console.log(mbit, kind, run + 1, JSON.stringify(short));
          console.log('   marks', JSON.stringify(m));
          if (waterfall && run === 0) {
            for (const q of requests) {
              console.log(
                `   ${String(q.start).padStart(6)} ${String(q.end ?? '-').padStart(6)} ${(q.bytes / 1024).toFixed(0).padStart(7)} KB ${q.status ?? ''} ${q.url.slice(0, 70)}`,
              );
            }
          }
        } finally {
          rmSync(profile, {recursive: true, force: true, maxRetries: 5});
        }
      }
      console.log(
        `== ${mbit || 'localhost'} ${kind}: ${times.join(', ')} ms (median ${[...times].sort((a, b) => a - b)[times.length >> 1]})`,
      );
    }
  }
} finally {
  server.kill();
  proxy.close();
}
if (jsonFile) writeFileSync(jsonFile, JSON.stringify(results, null, 1));
process.exit(0);
