// Reports where a game's start-up time goes, in headless Chrome against a dev
// server with the private art (pnpm dev).
//
//   node tools/perf/startup.mjs <devServerUrl> <first|reload|menu> [runs] [--json file] [--check]
//
//   first   a fresh browser profile: nothing cached, a first-ever visit
//   reload  the same profile loads the page, then loads it again (measured)
//   menu    the menu is up and has had time to load the art; Start is pressed
//   second  as menu, then back to the menu from the match, and Start again
//
// MENU_WAIT=<ms> presses Start that long after the menu is up, ready or not,
// instead of once the menu has the art. `programsAtPress` is how many shader
// programs the menu had compiled ahead of the match by then.
//
// Prints, per run, the phases (performance marks the app makes, `serf:*`), the
// requests and bytes, and the main-thread work; then the best run. The best of
// several is the number to quote on a busy machine; requests, bytes and
// programs do not depend on load. Spawns its own Chrome and closes only that.
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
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

const args = process.argv.slice(2);
const checkAt = args.indexOf('--check');
const checkBudget = checkAt >= 0 && args.splice(checkAt, 1).length > 0;
const jsonAt = args.indexOf('--json');
const jsonOut = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : undefined;
const [base, mode = 'first', runsArg] = args;
const runs = Number(runsArg ?? 3);
if (!base || !['first', 'reload', 'menu', 'second'].includes(mode)) {
  console.error('usage: startup.mjs <url> <first|reload|menu|second> [runs]');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function session(profile) {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      ...GPU_FLAGS,
      '--enable-gpu-rasterization',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--window-size=1280,800',
      '--no-first-run',
      'about:blank',
    ],
    {stdio: 'ignore'},
  );
  let ws;
  for (let i = 0; i < 600 && !ws; i++) {
    try {
      // Chrome writes the port it picked here once it is listening.
      const port = readFileSync(
        join(profile, 'DevToolsActivePort'),
        'utf8',
      ).split('\n')[0];
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      const tab = tabs.find(t => t.type === 'page');
      if (tab) {
        ws = new WebSocket(tab.webSocketDebuggerUrl);
        await new Promise((res, rej) => {
          ws.onopen = res;
          ws.onerror = rej;
        });
      }
    } catch {
      ws = undefined;
    }
    if (!ws) await sleep(200);
  }
  if (!ws) throw new Error('no chrome');
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    } else if (m.method) for (const l of listeners) l(m);
  };
  const send = (method, params = {}) =>
    new Promise(res => {
      const id = nextId++;
      pending.set(id, res);
      ws.send(JSON.stringify({id, method, params}));
      // A busy machine can be slow, but not this slow: say which call hung.
      setTimeout(() => {
        if (pending.delete(id)) res({error: `timeout in ${method}`});
      }, 120000);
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
  const until = async (expr, what, ms = 420000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await evaluate(expr)) return;
      await sleep(100);
    }
    throw new Error(`timeout: ${what}`);
  };
  return {
    send,
    evaluate,
    until,
    on: l => listeners.push(l),
    close: () => chrome.kill(),
  };
}

/** One run: navigate (or press Start) and read what the page recorded. */
async function measure(s, url, press) {
  const requests = new Map();
  const logs = [];
  let tracking = true;
  s.on(m => {
    if (!tracking) return;
    if (m.method === 'Network.requestWillBeSent')
      requests.set(m.params.requestId, {url: m.params.request.url, bytes: 0});
    else if (m.method === 'Network.loadingFinished') {
      const r = requests.get(m.params.requestId);
      if (r) r.bytes = m.params.encodedDataLength;
    } else if (m.method === 'Runtime.consoleAPICalled')
      logs.push(m.params.args.map(a => a.value ?? '').join(' '));
  });
  await s.send('Network.enable');
  await s.send('Runtime.enable');
  await s.send('Performance.enable');
  const profiling = process.env.PROFILE;
  if (profiling) {
    await s.send('Profiler.enable');
    await s.send('Profiler.setSamplingInterval', {interval: 250});
    await s.send('Profiler.start');
  }
  const before = await s.send('Performance.getMetrics');
  const programsAtPress = url
    ? 0
    : await s.evaluate('window.__serfWarm?.programs() ?? 0');
  if (url) await s.send('Page.navigate', {url});
  else await s.evaluate(press);
  await s.until(
    'window.__serfView?.stats().art === "on" && performance.getEntriesByName("serf:art-on").length > 0',
    'first frame with art',
  );
  const after = await s.send('Performance.getMetrics');
  if (profiling) {
    const {result} = await s.send('Profiler.stop');
    writeFileSync(profiling, JSON.stringify(result.profile));
  }
  tracking = false;
  const metric = (r, name) =>
    r.result.metrics.find(m => m.name === name)?.value ?? 0;
  const marks = await s.evaluate(`JSON.stringify(
    performance.getEntriesByType('mark').filter(e => e.name.startsWith('serf:'))
      .map(e => [e.name, Math.round(e.startTime)]))`);
  const programNames = await s.evaluate(
    'JSON.stringify(window.__serfView?.stats().programNames ?? [])',
  );
  const firstFrame = await s.evaluate(
    'JSON.stringify(performance.getEntriesByName("serf:first-frame")[0]?.detail ?? null)',
  );
  const programs = await s.evaluate(
    'window.__serfView?.stats().programs ?? -1',
  );
  const list = [...requests.values()];
  return {
    marks: Object.fromEntries(
      JSON.parse(marks).map(([k, v], _, all) => [
        k,
        v - (all.find(([n]) => n === 'serf:press')?.[1] ?? 0),
      ]),
    ),
    requests: list.length,
    artRequests: list.filter(r =>
      /^\/(art|animals|artpack)\//.test(new URL(r.url).pathname),
    ).length,
    artKb: Math.round(
      list
        .filter(r => /^\/(art|animals|artpack)\//.test(new URL(r.url).pathname))
        .reduce((n, r) => n + r.bytes, 0) / 1024,
    ),
    kb: Math.round(list.reduce((n, r) => n + r.bytes, 0) / 1024),
    mainThreadMs: Math.round(
      (metric(after, 'TaskDuration') - metric(before, 'TaskDuration')) * 1000,
    ),
    scriptMs: Math.round(
      (metric(after, 'ScriptDuration') - metric(before, 'ScriptDuration')) *
        1000,
    ),
    programsAtPress,
    programs,
    programNames: JSON.parse(programNames),
    firstFrame: JSON.parse(firstFrame),
    load: (await import('node:os')).loadavg()[0].toFixed(0),
    logs: logs.filter(l => /Art ready|\[match\]|serf/.test(l)),
  };
}

// QUERY="&pack=0" adds to the address: `pack=0` assembles the art the long way.
const extra = process.env.QUERY ?? '';
const game = `${base}/?seed=1&size=32&ai=1${extra}`;
const results = [];
const profile = mkdtempSync(join(tmpdir(), 'serf-startup-'));
try {
  for (let i = 0; i < runs; i++) {
    let result;
    if (mode === 'first') {
      const dir = mkdtempSync(join(tmpdir(), 'serf-startup-'));
      const s = await session(dir);
      await s.send('Page.enable');
      await s.send('Page.addScriptToEvaluateOnNewDocument', {
        source:
          "Object.defineProperty(document,'hidden',{get:()=>false});Object.defineProperty(document,'visibilityState',{get:()=>'visible'});",
      });
      result = await measure(s, game);
      // Time for the first page to send its pack (SETTLE=ms).
      await sleep(Number(process.env.SETTLE ?? 0));
      s.close();
      await sleep(500);
      rmSync(dir, {recursive: true, force: true, maxRetries: 5});
    } else {
      const s = await session(profile);
      await s.send('Page.enable');
      await s.send('Page.addScriptToEvaluateOnNewDocument', {
        source:
          "Object.defineProperty(document,'hidden',{get:()=>false});Object.defineProperty(document,'visibilityState',{get:()=>'visible'});",
      });
      if (mode === 'reload') {
        await s.send('Page.navigate', {url: game});
        await s.until('window.__serfView?.stats().art === "on"', 'warm-up');
        await sleep(1500);
        result = await measure(s, game);
      } else {
        await s.send('Page.navigate', {
          url: `${base}/${extra ? `?${extra.slice(1)}` : ''}`,
        });
        const press = `performance.mark('serf:press'); (document.querySelector('form button[type=submit]'))?.click(); true`;
        const onMenu = async () => {
          await s.until(
            "document.querySelector('form button[type=submit]') !== null",
            'the menu',
          );
          if (process.env.MENU_WAIT) await sleep(Number(process.env.MENU_WAIT));
          else {
            await s.until(
              'window.__serfArtReady === true',
              'the menu has loaded the art',
            );
            await sleep(500);
          }
        };
        await onMenu();
        if (mode === 'second') {
          await s.evaluate(press);
          await s.until(
            'window.__serfView?.stats().art === "on"',
            'the first match',
          );
          await sleep(1500);
          await s.evaluate(
            "[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Leave for the start menu').click(), true",
          );
          await onMenu();
          await s.evaluate('performance.clearMarks(), true');
        }
        result = await measure(s, undefined, press);
      }
      s.close();
      await sleep(500);
    }
    results.push(result);
    console.log(`run ${i + 1}:`, JSON.stringify(result));
  }
} finally {
  rmSync(profile, {recursive: true, force: true, maxRetries: 5});
}
// The frame the player sees with the art: the first, or, on a machine so busy
// that the match gave up waiting, the moment the art came in.
const key = r =>
  Math.max(
    r.marks['serf:first-frame'] ?? 0,
    r.marks['serf:art-on'] ?? Infinity,
  );
const best = results.reduce((a, b) => (key(b) < key(a) ? b : a));
console.log(`best of ${runs} (${mode}):`, JSON.stringify(best));
if (checkBudget) {
  // What does not depend on how busy the machine is: how much the start asks
  // for. `tools/perf/budget.json` holds the ceilings; raise one on purpose,
  // with the reason in the commit, when the art really grows.
  const budget = JSON.parse(
    readFileSync(new URL('./budget.json', import.meta.url), 'utf8'),
  )[mode];
  const over = Object.entries(budget).filter(([k, max]) => best[k] > max);
  for (const [k, max] of over) {
    console.error(`over budget: ${k} ${best[k]} > ${max}`);
  }
  if (over.length > 0) process.exit(1);
  console.log('within budget:', JSON.stringify(budget));
}
if (jsonOut)
  writeFileSync(jsonOut, JSON.stringify({mode, results, best}, null, 1));
process.exit(0);
