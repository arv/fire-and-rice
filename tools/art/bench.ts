/**
 * Measures the world view's test scene, or the game itself, on this Mac's
 * real GPU, with the dev server's art. macOS only. The counting is the crowd test's
 * (tools/crowd/bench.ts), which explains it.
 *
 *   node tools/art/bench.ts http://localhost:5173 [--seconds 8] [--uncapped]
 *       [--size 1440x900] [--setup file.js] [--shots dir] [--json file]
 *       <query>...
 *
 * where each query is the scene's, e.g. "view=near&walkers=500". A query
 * starting with `/` is a whole path instead of the scene's, and one starting
 * with `/?` is the game's: only its frames are counted. --setup names a script
 * run first in a page of the server, to leave a saved game for it to ?load=.
 */
import {execFileSync, spawn} from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {loadavg, tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseArgs} from 'node:util';

const {values, positionals} = parseArgs({
  allowPositionals: true,
  options: {
    seconds: {type: 'string', default: '8'},
    uncapped: {type: 'boolean', default: false},
    size: {type: 'string', default: '1440x900'},
    /** Seconds to let the page settle before counting. */
    settle: {type: 'string', default: '4'},
    setup: {type: 'string'},
    shots: {type: 'string'},
    json: {type: 'string'},
  },
});
const [base, ...queries] = positionals;
if (!base || queries.length === 0) {
  console.error('usage: node tools/art/bench.ts <server url> <query>...');
  process.exit(1);
}
const seconds = Number(values.seconds);
const [width, height] = values.size.split('x').map(Number) as [number, number];
const CHROME =
  process.env['CHROME_PATH'] ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** GPU nanoseconds charged so far, by process id. */
function gpuTimes(): Map<number, number> {
  const out = execFileSync(
    'ioreg',
    ['-r', '-c', 'IOAccelerator', '-d', '3', '-l', '-w0'],
    {encoding: 'utf8', maxBuffer: 64 << 20},
  );
  const times = new Map<number, number>();
  for (const block of out.split('+-o ')) {
    const who = /"IOUserClientCreator" = "pid (\d+),/.exec(block);
    if (!who) continue;
    const pid = Number(who[1]);
    let sum = times.get(pid) ?? 0;
    for (const m of block.matchAll(/"accumulatedGPUTime"=(\d+)/g)) {
      sum += Number(m[1]);
    }
    times.set(pid, sum);
  }
  return times;
}

function processes(): {pid: number; command: string}[] {
  return execFileSync('ps', ['-Axww', '-o', 'pid=,command='], {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  })
    .split('\n')
    .flatMap(line => {
      const m = /^\s*(\d+)\s+(.*)$/.exec(line);
      return m ? [{pid: Number(m[1]), command: m[2]!}] : [];
    });
}

/** The three programs using most of the processor, other than this one. */
function busiest(skip: string): string {
  return execFileSync('ps', ['-Axr', '-o', '%cpu=,command='], {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  })
    .split('\n')
    .filter(l => l.trim() && !l.includes(skip) && !l.includes('ps -Axr'))
    .slice(0, 3)
    .map(l => {
      const [cpu, ...rest] = l.trim().split(/\s+/);
      const command = rest.join(' ').split(' -')[0]!;
      return `${command.slice(command.lastIndexOf('/') + 1)} ${cpu}%`;
    })
    .join(', ');
}

const profile = mkdtempSync(join(tmpdir(), 'artbench-'));
const debugPort = 9600 + (process.pid % 300);
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--use-angle=metal',
    '--hide-scrollbars',
    '--no-first-run',
    `--user-data-dir=${profile}`,
    `--remote-debugging-port=${debugPort}`,
    ...(values.uncapped
      ? ['--disable-gpu-vsync', '--disable-frame-rate-limit']
      : []),
    'about:blank',
  ],
  {stdio: 'ignore'},
);
const chromeGone = new Promise(r => chrome.once('exit', r));

async function debuggerUrl(): Promise<string> {
  for (let i = 0; i < 80; i++) {
    try {
      const list = (await (
        await fetch(`http://127.0.0.1:${debugPort}/json/list`)
      ).json()) as {type: string; webSocketDebuggerUrl: string}[];
      const page = list.find(t => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // not up yet
    }
    await sleep(250);
  }
  throw new Error('Chrome never opened its debugging port');
}

interface Reply {
  id?: number;
  method?: string;
  error?: {message: string};
  result?: Record<string, any>;
  params?: Record<string, any>;
}

let ws: WebSocket | undefined;
const rows: Record<string, unknown>[] = [];
try {
  const socket = new WebSocket(await debuggerUrl());
  ws = socket;
  await new Promise((res, rej) => {
    socket.onopen = res;
    socket.onerror = rej;
  });
  let nextId = 1;
  const pending = new Map<number, (r: Reply) => void>();
  const errors: string[] = [];
  socket.onmessage = event => {
    const msg = JSON.parse(String(event.data)) as Reply;
    if (msg.id !== undefined) {
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
    } else if (
      process.env['BENCH_LOG'] &&
      msg.method === 'Runtime.consoleAPICalled'
    ) {
      console.error(JSON.stringify(msg.params?.['args']).slice(0, 400));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(JSON.stringify(msg.params).slice(0, 600));
    } else if (
      msg.method === 'Runtime.consoleAPICalled' &&
      (msg.params?.['type'] === 'error' || msg.params?.['type'] === 'warning')
    ) {
      errors.push(JSON.stringify(msg.params?.['args']).slice(0, 600));
    }
  };
  const send = (method: string, params: object = {}) =>
    new Promise<Record<string, any>>((resolve, reject) => {
      const id = nextId++;
      // A command whose page went away is never answered.
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method}: no answer in 30 s`));
      }, 30_000);
      pending.set(id, r => {
        clearTimeout(timer);
        if (r.error) reject(new Error(r.error.message));
        else resolve(r.result!);
      });
      socket.send(JSON.stringify({id, method, params}));
    });
  const evaluate = async <T>(expression: string): Promise<T> => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r['exceptionDetails']) {
      throw new Error(JSON.stringify(r['exceptionDetails']));
    }
    return r['result'].value as T;
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      Object.defineProperty(document, 'hidden', {get: () => false});
      window.flushes = 0;
      const flush = WebGL2RenderingContext.prototype.flush;
      WebGL2RenderingContext.prototype.flush = function () {
        window.flushes++;
        return flush.call(this);
      };`,
  });

  if (values.setup) {
    await send('Page.navigate', {
      url: new URL('/src/render/dev/scene.html?walkers=1&art=0', base).href,
    });
    await sleep(2000);
    const made = await evaluate<unknown>(readFileSync(values.setup, 'utf8'));
    console.log(`setup: ${JSON.stringify(made)}`);
  }

  if (values.shots) mkdirSync(values.shots, {recursive: true});
  for (const query of queries) {
    errors.length = 0;
    const game = query.startsWith('/?');
    const path = query.startsWith('/')
      ? query
      : `/src/render/dev/scene.html?${query}`;
    await send('Page.navigate', {url: 'about:blank'});
    await sleep(200);
    const started = performance.now();
    await send('Page.navigate', {url: new URL(path, base).href});
    let up = false;
    for (let i = 0; i < 600 && !up; i++) {
      up = await evaluate<boolean>(
        game
          ? 'window.flushes > 30'
          : '!!window.scene && window.flushes > 5 && window.scene.ready()',
      ).catch(() => false);
      if (!up) await sleep(100);
    }
    if (!up) {
      const state = await evaluate<string>(
        'JSON.stringify([!!window.scene, window.flushes, window.scene?.view.stats()])',
      ).catch(String);
      throw new Error(`${query}: never ready ${state}\n${errors.join('\n')}`);
    }
    const upMs = performance.now() - started;
    await sleep(Number(values.settle) * 1000);

    const gpuPid = processes().find(
      p => p.command.includes(profile) && p.command.includes('gpu-process'),
    )?.pid;
    if (gpuPid === undefined) throw new Error('no GPU process found');

    await evaluate('window.flushes = 0; window.scene?.reset()');
    const gpu0 = gpuTimes();
    const t0 = performance.now();
    await sleep(seconds * 1000);
    const gpu1 = gpuTimes();
    const flushes = await evaluate<number>('window.flushes');
    const wall = (performance.now() - t0) / 1000;
    const stats = game
      ? {}
      : await evaluate<Record<string, number>>('window.scene.measured()');

    const busy = (pid: number) =>
      ((gpu1.get(pid) ?? 0) - (gpu0.get(pid) ?? 0)) / 1e6;
    const ours = busy(gpuPid);
    const others = [...gpu1.keys()]
      .filter(pid => pid !== gpuPid)
      .reduce((s, pid) => s + Math.max(0, busy(pid)), 0);
    const row = {
      query,
      fps: flushes / wall,
      ...stats,
      upMs,
      gpuMs: ours / Math.max(1, flushes),
      gpuBusy: ours / (wall * 10),
      othersGpuBusy: others / (wall * 10),
      load: loadavg()[0]!,
      busiest: busiest(profile),
      errors: errors.slice(0, 4),
    };
    rows.push(row);
    const n = (v: number | undefined, d = 1) => (v ?? NaN).toFixed(d);
    console.log(
      `${query}\n  ${n(row.fps)} fps, worst gap ${n(stats['worstMs'], 0)} ms, ` +
        `main thread ${n(stats['cpuMs'], 2)} ms/frame, GPU ${n(row.gpuMs, 2)} ms/frame ` +
        `(${n(row.gpuBusy, 0)}% busy; others ${n(row.othersGpuBusy, 0)}%)\n  ` +
        `${n(stats['drawCalls'], 0)} calls, ${n((stats['triangles'] ?? 0) / 1e6, 2)}M tris, ` +
        `${n(stats['people'], 0)} people, distance ${n(stats['distance'], 0)}, ` +
        `ready in ${n(upMs / 1000, 2)} s; load ${n(row.load)}; ${row.busiest}`,
    );
    for (const e of row.errors) console.log(`  [console] ${e}`);
    if (values.shots) {
      // As JPEG: Node's WebSocket drops a reply of more than about 4 MB,
      // which a PNG of a view this size is.
      // The game's picture is the whole page, with its panels.
      const shot = game
        ? ((
            await send('Page.captureScreenshot', {
              format: 'jpeg',
              quality: 86,
            })
          )['data'] as string)
        : (await evaluate<string>('window.scene.snapshot()')).replace(
            /^[^,]*,/,
            '',
          );
      writeFileSync(
        join(values.shots, `${query.replace(/[^a-zA-Z0-9]+/g, '-')}.jpg`),
        Buffer.from(shot, 'base64'),
      );
    }
  }
  if (values.json) writeFileSync(values.json, JSON.stringify(rows, null, 1));
} finally {
  ws?.close();
  chrome.kill();
  await Promise.race([chromeGone, sleep(3000)]);
  try {
    rmSync(profile, {recursive: true, force: true});
  } catch {
    // the system clears its temporary directory
  }
}
