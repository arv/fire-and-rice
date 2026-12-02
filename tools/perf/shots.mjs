// Two screenshots of the same seed and camera, one with the art from the pack
// and one assembled from the pieces (`?pack=0`), taken with the match paused
// right after the art comes in, so that what differs is the art alone.
//
//   node tools/perf/shots.mjs <devServerUrl> <outDir>
import {spawn} from 'node:child_process';
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const [base, outDir] = process.argv.slice(2);
mkdirSync(outDir, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function shot(query, name) {
  const profile = mkdtempSync(join(tmpdir(), 'serf-shot-'));
  const chrome = spawn(
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    [
      '--headless=new',
      '--use-angle=metal',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--window-size=1280,800',
      '--no-first-run',
      'about:blank',
    ],
    {stdio: 'ignore'},
  );
  try {
    let ws;
    for (let i = 0; i < 600 && !ws; i++) {
      try {
        const port = readFileSync(
          join(profile, 'DevToolsActivePort'),
          'utf8',
        ).split('\n')[0];
        const tabs = await (
          await fetch(`http://127.0.0.1:${port}/json`)
        ).json();
        const tab = tabs.find(t => t.type === 'page');
        ws = new WebSocket(tab.webSocketDebuggerUrl);
        await new Promise((res, rej) => {
          ws.onopen = res;
          ws.onerror = rej;
        });
      } catch {
        ws = undefined;
        await sleep(200);
      }
    }
    let id = 1;
    const pending = new Map();
    ws.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) pending.get(m.id)(m);
    };
    const send = (method, params = {}) =>
      new Promise(res => {
        const i = id++;
        pending.set(i, res);
        ws.send(JSON.stringify({id: i, method, params}));
      });
    const evaluate = async expr =>
      (
        await send('Runtime.evaluate', {
          expression: expr,
          awaitPromise: true,
          returnByValue: true,
        })
      ).result?.result?.value;
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source:
        "Object.defineProperty(document,'hidden',{get:()=>false});Object.defineProperty(document,'visibilityState',{get:()=>'visible'});",
    });
    await send('Page.navigate', {url: `${base}/?seed=7&size=32${query}`});
    for (let i = 0; i < 4000; i++) {
      if (
        await evaluate('performance.getEntriesByName("serf:art-on").length > 0')
      )
        break;
      await sleep(100);
    }
    // Hold the world where it is, then let the view settle on it.
    await evaluate(
      `window.dispatchEvent(new KeyboardEvent('keydown', {code: 'Space', key: ' '}))`,
    );
    await sleep(3000);
    const r = await send('Page.captureScreenshot', {format: 'png'});
    writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
  } finally {
    chrome.kill();
  }
}

await shot('', 'pack.png');
await shot('&pack=0', 'assembled.png');
process.exit(0);
