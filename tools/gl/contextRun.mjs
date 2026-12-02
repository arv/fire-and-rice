// Drives the dev server in headless Chrome to (1) lose and restore the WebGL
// context mid-match and (2) start a match, quit and start again, reading
// renderer.info.memory and the JS heap each time.
//
//   [MENU_MS=12000] node tools/gl/contextRun.mjs <devServerUrl> <outDir> [rounds]
//
// Spawns its own Chrome and closes only that one. Needs a dev server with the
// private art (pnpm dev) and Node 22+ (global WebSocket).
import {spawn} from 'node:child_process';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// CHROME=<path> runs another browser, such as a Linux container's Chromium,
// which draws with SwiftShader (a software renderer): its times are not a
// Mac's, but its counts of programs and requests are.
const CHROME =
  process.env.CHROME ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const GPU_FLAGS = process.env.CHROME
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox']
  : ['--use-angle=metal'];

const [base, outDir, roundsArg] = process.argv.slice(2);
const rounds = Number(roundsArg ?? 5);
mkdirSync(outDir, {recursive: true});
const profile = mkdtempSync(join(tmpdir(), 'serf-gl-'));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    ...GPU_FLAGS,
    '--enable-gpu-rasterization',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1280,800',
    '--no-first-run',
    'about:blank',
  ],
  {stdio: 'ignore'},
);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws;
let nextId = 1;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const tab = tabs.find(t => t.type === 'page');
      if (tab) {
        ws = new WebSocket(tab.webSocketDebuggerUrl);
        await new Promise((res, rej) => {
          ws.onopen = res;
          ws.onerror = rej;
        });
        ws.onmessage = e => {
          const m = JSON.parse(e.data);
          if (m.id && pending.has(m.id)) {
            pending.get(m.id)(m);
            pending.delete(m.id);
          }
        };
        return;
      }
    } catch {}
    await sleep(200);
  }
  throw new Error('no chrome');
}
const send = (method, params = {}) =>
  new Promise(res => {
    const id = nextId++;
    pending.set(id, res);
    ws.send(JSON.stringify({id, method, params}));
  });
const evaluate = async expr => {
  const r = await send('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  });
  if (r.result?.exceptionDetails)
    throw new Error(JSON.stringify(r.result.exceptionDetails));
  return r.result?.result?.value;
};
const shot = async name => {
  const r = await send('Page.captureScreenshot', {format: 'png'});
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
};
const until = async (expr, what, ms = 60000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await evaluate(expr)) return;
    await sleep(250);
  }
  throw new Error(`timeout: ${what}`);
};
const heap = async () => {
  await send('HeapProfiler.collectGarbage');
  const r = await send('Performance.getMetrics');
  return r.result.metrics.find(m => m.name === 'JSHeapUsedSize').value / 1e6;
};
const stats = () =>
  evaluate('JSON.stringify(window.__serfView?.stats())').then(JSON.parse);
const url = seed => `${base}/?seed=${seed}&size=32&ai=1`;
const log = [];
const note = (...a) => {
  const line = a.join(' ');
  console.log(line);
  log.push(line);
};

try {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Performance.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // A hidden page would not run rAF; pin it visible.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      "Object.defineProperty(document,'hidden',{get:()=>false});Object.defineProperty(document,'visibilityState',{get:()=>'visible'});",
  });
  await send('Page.navigate', {url: url(1)});
  const ready = 'window.__serfView?.stats().art === "on"';
  await until(ready, 'art on');
  await sleep(2500);
  await shot('1-before.png');
  const before = await stats();
  note('before loss', JSON.stringify(before));

  // ---- (1) lose and restore
  await evaluate(`(() => {
    const gl = document.getElementById('canvas').getContext('webgl2');
    window.__lose = gl.getExtension('WEBGL_lose_context');
    window.__lose.loseContext();
  })()`);
  await sleep(1200);
  note(
    'notice while lost:',
    await evaluate("document.body.innerText.includes('graphics card dropped')"),
  );
  await shot('2-lost.png');
  await evaluate('window.__lose.restoreContext()');
  await sleep(3500);
  await shot('3-restored.png');
  const after = await stats();
  note('after restore', JSON.stringify(after));
  note(
    'picture-back notice:',
    await evaluate("document.body.innerText.includes('picture is back')"),
  );
  const px = await evaluate(`(() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 40;
    const g = c.getContext('2d'); g.drawImage(document.getElementById('canvas'), 0, 0, 64, 40);
    const d = g.getImageData(0, 0, 64, 40).data; let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 30) lit++;
    return lit / 2560;
  })()`);
  note(
    'fraction of canvas not black after restore (drawn through 2d copy):',
    px,
  );
  // Lose twice more, to be sure it is repeatable.
  for (let i = 0; i < 2; i++) {
    await evaluate('window.__lose.loseContext()');
    await sleep(500);
    await evaluate('window.__lose.restoreContext()');
    await sleep(2500);
  }
  note('after 3 cycles', JSON.stringify(await stats()));

  // ---- (2) leak run: quit and start again
  const readings = [];
  if (process.env.CONTROL) {
    // No match at all: the same navigations between menus, for the heap's
    // own drift.
    for (let round = 0; round < rounds; round++) {
      await evaluate(`window.navigation.navigate('/?c=${round}')`);
      await sleep(4000);
      note('control', round, Math.round((await heap()) * 10) / 10);
    }
    chrome.kill();
    process.exit(0);
  }
  for (let round = 0; round < rounds; round++) {
    await evaluate(`window.navigation.navigate('/')`);
    // MENU_MS=<ms> stays longer on the menu, so that it gets the match ready
    // (app/warmStart.ts) and the match is handed its renderer.
    await sleep(Number(process.env.MENU_MS ?? 1500));
    await evaluate(`window.navigation.navigate('${url(1).replace(base, '')}')`);
    await until(ready, 'art on, round ' + round);
    await sleep(2500);
    const s = await stats();
    const h = await heap();
    const canvases = await evaluate(
      "document.querySelectorAll('canvas').length",
    );
    readings.push({round, ...s, canvases, heapMB: Math.round(h * 10) / 10});
    note('round', round, JSON.stringify(readings.at(-1)));
  }
  await shot('4-after-rounds.png');
  writeFileSync(join(outDir, 'run.log'), log.join('\n') + '\n');
} finally {
  chrome.kill();
  await sleep(500);
}
process.exit(0);
