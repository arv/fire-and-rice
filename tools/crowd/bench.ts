/**
 * Measures the crowd page on this Mac's real GPU. macOS only.
 *
 *   pnpm exec vite build tools/crowd --base ./ --outDir <dir> --emptyOutDir
 *   node tools/crowd/bench.ts <dir> [--seconds 10] [--uncapped] [--json f]
 *       [--shots dir] <query>...
 *
 * where each query is the page's, e.g. "approach=bones&count=500".
 *
 * Headless Chrome on ANGLE Metal, drawing 2880x1514. What is counted:
 *
 * - frames: draws, one `gl.flush` each (the page flushes once per draw and
 *   skips refreshes the GPU is not ready for), checked against the page's
 *   own count;
 * - GPU ms a frame: the time the kernel charged this Chrome's GPU process
 *   (`accumulatedGPUTime` in the IOAccelerator registry), over the frames.
 *   WebGL's timer query is no use here: on ANGLE Metal it includes waiting;
 * - CPU ms a frame: on the page's main thread, timed in the page; and the
 *   whole CPU time of the renderer and GPU processes, from `ps`.
 *
 * Also reported: what everything else was using of the GPU meanwhile.
 */
import {execFileSync, spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {loadavg, tmpdir} from 'node:os';
import {extname, join, normalize} from 'node:path';
import {parseArgs} from 'node:util';
import type {CrowdStats} from './main.ts';

const {values, positionals} = parseArgs({
  allowPositionals: true,
  options: {
    seconds: {type: 'string', default: '10'},
    uncapped: {type: 'boolean', default: false},
    json: {type: 'string'},
    shots: {type: 'string'},
  },
});
const [dist, ...queries] = positionals;
if (!dist || queries.length === 0) {
  console.error('usage: node tools/crowd/bench.ts <built dir> <query>...');
  process.exit(1);
}
const seconds = Number(values.seconds);
const WIDTH = 1440;
const HEIGHT = 757;
const CHROME =
  process.env.CHROME_PATH ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

const server = createServer((req, res) => {
  const path = normalize(new URL(req.url!, 'http://x').pathname);
  try {
    const body = readFileSync(join(dist, path === '/' ? 'index.html' : path));
    res.setHeader(
      'Content-Type',
      extname(path) === '.js' ? 'text/javascript' : 'text/html',
    );
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.end();
  }
});
await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
const {port: httpPort} = server.address() as {port: number};

/** GPU nanoseconds charged so far, by process id. */
function gpuTimes(): Map<number, number> {
  const out = execFileSync(
    'ioreg',
    ['-r', '-c', 'IOAccelerator', '-d', '3', '-l', '-w0'],
    {encoding: 'utf8', maxBuffer: 64 << 20},
  );
  const times = new Map<number, number>();
  // One block per GPU client; within it the properties come in any order.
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

interface Proc {
  pid: number;
  /** CPU seconds used so far. */
  cpu: number;
  command: string;
}

function processes(): Proc[] {
  return execFileSync('ps', ['-Axww', '-o', 'pid=,time=,command='], {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  })
    .split('\n')
    .flatMap(line => {
      const m = /^\s*(\d+)\s+(\d+):(\d+\.\d+)\s+(.*)$/.exec(line);
      return m
        ? [
            {
              pid: Number(m[1]),
              cpu: Number(m[2]) * 60 + Number(m[3]),
              command: m[4]!,
            },
          ]
        : [];
    });
}

const profile = mkdtempSync(join(tmpdir(), 'crowdbench-'));
const debugPort = 9300 + (process.pid % 300);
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

const rows: Record<string, unknown>[] = [];
let ws: WebSocket | undefined;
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
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(JSON.stringify(msg.params));
    } else if (
      msg.method === 'Runtime.consoleAPICalled' &&
      msg.params?.type === 'error'
    ) {
      errors.push(JSON.stringify(msg.params.args));
    }
  };
  socket.onclose = () => {
    for (const settle of pending.values()) {
      settle({error: {message: 'DevTools socket closed'}});
    }
    pending.clear();
  };
  const send = (method: string, params: object = {}) =>
    new Promise<Record<string, any>>((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) {
        reject(new Error('DevTools socket closed'));
        return;
      }
      const id = nextId++;
      pending.set(id, r =>
        r.error ? reject(new Error(r.error.message)) : resolve(r.result!),
      );
      socket.send(JSON.stringify({id, method, params}));
    });
  const evaluate = async <T>(expression: string): Promise<T> => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result.value as T;
  };

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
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

  for (const query of queries) {
    errors.length = 0;
    await send('Page.navigate', {
      url: `http://127.0.0.1:${httpPort}/?${query}`,
    });
    await sleep(500);
    let up = false;
    for (let i = 0; i < 120 && !up; i++) {
      up = await evaluate<boolean>(
        `!!window.crowd && location.search === ${JSON.stringify('?' + query)} && window.crowd.stats().frames > 5`,
      ).catch(() => false);
      if (!up) await sleep(500);
    }
    if (!up) throw new Error(`${query}: never drew. ${errors.join('\n')}`);
    await sleep(4000);

    const mine = processes().filter(p => p.command.includes(profile));
    const gpuPid = mine.find(p =>
      p.command.includes('--type=gpu-process'),
    )?.pid;
    const rendererPids = mine
      .filter(p => p.command.includes('--type=renderer'))
      .map(p => p.pid);
    const cpuOf = (pids: number[]) =>
      processes()
        .filter(p => pids.includes(p.pid))
        .reduce((s, p) => s + p.cpu, 0);
    if (gpuPid === undefined) throw new Error('no GPU process found');

    await evaluate('window.crowd.reset(); window.flushes = 0');
    const gpu0 = gpuTimes();
    const t0 = performance.now();
    const rcpu0 = cpuOf(rendererPids);
    const gcpu0 = cpuOf([gpuPid]);
    await sleep(seconds * 1000);
    const gpu1 = gpuTimes();
    const t1 = performance.now();
    const rcpu1 = cpuOf(rendererPids);
    const gcpu1 = cpuOf([gpuPid]);
    const {stats, flushes} = await evaluate<{
      stats: CrowdStats;
      flushes: number;
    }>('({stats: window.crowd.stats(), flushes: window.flushes})');

    const wall = (t1 - t0) / 1000;
    // Frames over the same stretch as the process counters.
    const frames = stats.fps * wall;
    const busy = (pid: number) =>
      ((gpu1.get(pid) ?? 0) - (gpu0.get(pid) ?? 0)) / 1e6;
    const ours = busy(gpuPid);
    const others = [...gpu1.keys()]
      .filter(pid => pid !== gpuPid)
      .reduce((s, pid) => s + Math.max(0, busy(pid)), 0);
    const row = {
      query,
      ...stats,
      flushes,
      gpuMs: ours / frames,
      gpuBusy: ours / (wall * 10),
      othersGpuBusy: others / (wall * 10),
      rendererCpuMs: ((rcpu1 - rcpu0) * 1000) / frames,
      gpuProcessCpuMs: ((gcpu1 - gcpu0) * 1000) / frames,
      load: loadavg()[0],
      errors: errors.slice(0, 3),
    };
    rows.push(row);
    const n = (v: number, d = 1) => v.toFixed(d);
    console.log(
      `${query.padEnd(52)} ${n(stats.fps).padStart(5)} fps (p95 ${n(stats.p95)} ms, worst ${n(stats.worst, 0)}; flush ${flushes}/${stats.frames})  ` +
        `main sim ${n(stats.sim, 2)} pose ${n(stats.pose, 2)} render ${n(stats.render, 2)}  ` +
        `procCPU r ${n(row.rendererCpuMs)} g ${n(row.gpuProcessCpuMs)}  ` +
        `GPU ${n(row.gpuMs, 2)} ms (${n(row.gpuBusy, 0)}% busy, others ${n(row.othersGpuBusy, 0)}%)  ` +
        `load ${n(row.load!)}  ` +
        `${stats.calls} calls ${n(stats.triangles / 1e6, 2)}M tris  shown ${stats.shown}  ${stats.width}x${stats.height}`,
    );
    for (const e of row.errors) console.log(`  [error] ${e}`);
    if (values.shots) {
      const shot = await send('Page.captureScreenshot', {format: 'png'});
      writeFileSync(
        join(values.shots, `${query.replace(/[=&]/g, '-')}.png`),
        Buffer.from(shot.data as string, 'base64'),
      );
    }
  }
  if (rows.length > 0) console.log(`GPU: ${String(rows[0]!.gpu)}`);
  if (values.json) writeFileSync(values.json, JSON.stringify(rows, null, 1));
} finally {
  ws?.close();
  chrome.kill();
  await Promise.race([chromeGone, sleep(3000)]);
  server.close();
  try {
    rmSync(profile, {recursive: true, force: true});
  } catch {
    // the system clears its temporary directory
  }
}
