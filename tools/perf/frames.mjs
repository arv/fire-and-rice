// Frame rate of a running match, in a real (headed) Chrome on this machine.
//
//   node tools/perf/frames.mjs <url> [<url> ...] [options]
//
//   --settle s    seconds after the first frame before measuring (default 15)
//   --secs s      seconds per measurement (default 8)
//   --rounds n    measurements of each variant, interleaved (default 2)
//   --size WxH    window, in CSS pixels (default 1650x1100)
//   --look name   the HUD look to set before loading (float, scroll, ...)
//
// Each url is a match's address on a server already running (a build of
// some commit, `vite preview --port N`). For each, it reports frames the
// game drew a second, requestAnimationFrame callbacks a second, the GPU time
// of the WebGL frame (EXT_disjoint_timer_query_webgl2, median and p90) and
// the drawing buffer's width, with the HUD as it is and with it hidden. A
// drawn rate well under the callback rate with a short GPU time is the
// page's compositing, not the 3D. Headed, not headless: a headless page has
// no compositor of the screen's, which is what is being measured.
//
// Spawns its own Chrome with a throwaway profile and closes only that.
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const args = process.argv.slice(2);
const option = (name, otherwise) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? otherwise : args.splice(at, 2)[1];
};
const settle = Number(option('settle', 15));
const secs = Number(option('secs', 8));
const rounds = Number(option('rounds', 2));
const [width, height] = option('size', '1650x1100').split('x').map(Number);
const look = option('look');
const urls = args;
if (urls.length === 0) {
  console.error('usage: frames.mjs <url> [<url> ...] [options]');
  process.exit(2);
}
const CHROME =
  process.env.CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const profile = mkdtempSync(join(tmpdir(), 'frames-'));
const chrome = spawn(
  CHROME,
  [
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height + 90}`,
    '--window-position=0,0',
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank',
  ],
  {stdio: 'ignore'},
);

let page;
for (let i = 0; i < 600 && !page; i++) {
  await sleep(100);
  try {
    const [p] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split(
      '\n',
    );
    const tabs = await (await fetch(`http://127.0.0.1:${p}/json`)).json();
    page = tabs.find(t => t.type === 'page');
  } catch {
    // Not listening yet.
  }
}
if (!page) throw new Error('Chrome did not start');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});
let next = 1;
const pending = new Map();
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id) {
    pending.get(m.id)?.(m);
    pending.delete(m.id);
  }
};
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = next++;
    pending.set(id, m =>
      m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result),
    );
    ws.send(JSON.stringify({id, method, params}));
  });
const evaluate = async expression => {
  const r = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate');
  }
  return r.result.value;
};
const until = async (expression, what, ms = 120_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await evaluate(expression).catch(() => false)) return;
    await sleep(200);
  }
  throw new Error(`timeout: ${what}`);
};

/** One measurement, in the page: `hide` is CSS put in for its length. */
const measure = (ms, hide) => `new Promise(res => {
  const gl = document.getElementById('canvas').getContext('webgl2');
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const style = document.createElement('style');
  style.textContent = ${JSON.stringify(hide)};
  document.head.append(style);
  setTimeout(() => {
    let drawn = 0, rafs = 0, query = null;
    const queries = [];
    const flush = gl.flush, clear = gl.clear;
    gl.clear = function (m) {
      if (ext && !query) {
        query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      }
      return clear.call(this, m);
    };
    gl.flush = function () {
      drawn++;
      if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); queries.push(query); query = null; }
      return flush.call(this);
    };
    const t0 = performance.now();
    const tick = t => { rafs++; if (t - t0 < ${ms}) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    setTimeout(() => {
      gl.flush = flush; gl.clear = clear; style.remove();
      setTimeout(() => {
        const g = queries
          .filter(q => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE))
          .map(q => gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
          .sort((a, b) => a - b);
        const at = p => g.length ? +g[Math.floor(p * (g.length - 1))].toFixed(1) : null;
        res({
          drawn: +(drawn * 1000 / ${ms}).toFixed(1),
          rafs: +(rafs * 1000 / ${ms}).toFixed(1),
          gpu50: at(0.5), gpu90: at(0.9),
          buffer: gl.drawingBufferWidth,
        });
      }, 300);
    }, ${ms});
  }, 500);
})`;

await send('Page.enable');
for (const url of urls) {
  const origin = new URL(url).origin;
  if (look) {
    await send('Page.navigate', {url: origin});
    await until('document.readyState === "complete"', 'menu');
    await evaluate(
      `(() => { const v = JSON.parse(localStorage.getItem('serf-view') || '{}'); v.look = ${JSON.stringify(look)}; localStorage.setItem('serf-view', JSON.stringify(v)); })()`,
    );
  }
  await send('Page.navigate', {url});
  await until(
    `performance.getEntriesByName('serf:first-frame').length > 0`,
    `first frame of ${url}`,
  );
  await sleep(settle * 1000);
  const build = await evaluate(
    `document.querySelector('#loading .build')?.textContent?.trim() ?? ''`,
  );
  const result = {url, build, hud: [], noHud: []};
  for (let r = 0; r < rounds; r++) {
    result.hud.push(await evaluate(measure(secs * 1000, '')));
    result.noHud.push(
      await evaluate(measure(secs * 1000, '#ui{visibility:hidden!important}')),
    );
  }
  console.log(JSON.stringify(result));
}

ws.close();
chrome.kill();
await new Promise(done => chrome.on('exit', done));
rmSync(profile, {recursive: true, force: true});
