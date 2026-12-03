// Drives the dev server in headless Chromium and lists what moved on screen
// that the player did not move: see shiftProbe.mjs for how it is measured.
//
//   pnpm dev   (in another shell)
//   node tools/ui/shiftRun.mjs [scene] [WIDTHxHEIGHT] [minutes]
//
// scene: game (default), menu, lobby. Every page is opened with ?art=0:
// the art is not the interface, and its transfer is more than Playwright's
// pipe takes in one message. Needs Playwright where Node can find
// it (it is not a dependency of the game). The lobby scene needs the relay
// too (pnpm server). Writes shift-<scene>.json and screenshots to
// SHIFT_OUT (default: the system's temporary folder).
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const OUT = process.env.SHIFT_OUT ?? join(tmpdir(), 'serf-shift');
mkdirSync(OUT, {recursive: true});
const [scene = 'game', size = '1280x800', minutesArg = '3'] =
  process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const probe = readFileSync(
  new URL('./shiftProbe.mjs', import.meta.url),
  'utf8',
);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({viewport: {width, height}});
await page.addInitScript(probe);
const phase = name => (
  console.log(new Date().toISOString().slice(11, 19), name),
  page.evaluate(n => {
    window.__shift.sample();
    window.__shift.phase = n;
  }, name)
);
const shot = name =>
  page.screenshot({path: join(OUT, `${scene}-${size}-${name}.png`)});

async function game() {
  await page.goto(`${BASE}?seed=7&players=2&nofog=1&art=0`);
  await page.waitForSelector('.topbar', {timeout: 120_000});
  await page.waitForFunction(() => window.__serfMatch, null, {
    timeout: 120_000,
  });
  await sleep(3000);
  await shot('start');
  await phase('idle at normal speed');
  await sleep(8000);
  await page.click('button[aria-label="Four times as fast"]');
  await phase('idle at 4x');
  await sleep(8000);

  // Stocks from little to thousands, weather and alerts, from the world.
  const hq = await page.evaluate(() => {
    const b = [...window.__serfMatch.mirror.buildings.values()].find(
      b => b.owner === 0 && b.type === 1,
    );
    return {x: b.x, y: b.y};
  });
  const admin = (action, arg, count, x = hq.x, y = hq.y) =>
    page.evaluate(c => window.__serfMatch.send([c]), {
      kind: 24,
      action,
      arg,
      count,
      x,
      y,
    });
  // Rice (5) and coin (27) from a few to thousands.
  for (const [good, count] of [
    [5, 9],
    [5, 90],
    [5, 900],
    [27, 9],
    [27, 90],
    [27, 900],
    [27, 9000],
  ]) {
    await phase(`grant good ${good} x${count}`);
    await admin(2, good, count);
    await sleep(1500);
  }
  const goods = await page.evaluate(async () => {
    const {GOOD_IDS} = await import('/src/sim/defs/goods.ts');
    return GOOD_IDS;
  });
  await phase('grant every good');
  await page.evaluate(
    ({goods, hq}) =>
      window.__serfMatch.send(
        goods.map(g => ({kind: 24, action: 2, arg: g, count: 400, ...hq})),
      ),
    {goods, hq},
  );
  await sleep(2000);

  // Sites first, then everything built at once.
  const types = await page.evaluate(async () => {
    const {BUILDING_DEFS} = await import('/src/sim/defs/buildings.ts');
    return BUILDING_DEFS.filter(d => d.buildable).map(d => d.id);
  });
  // Each kind on a ring of its own round the headquarters; most spots are
  // refused, some are taken.
  const place = (list, ring0) =>
    page.evaluate(
      ({list, ring0, hq}) => {
        const commands = [];
        list.forEach((type, k) => {
          const ring = ring0 + k;
          for (let i = 0; i < 24; i++) {
            const a = (i / 24) * Math.PI * 2 + ring;
            const r = 6 + ring * 2 + (i % 3) * 2;
            commands.push({
              kind: 10,
              building: type,
              x: Math.round(hq.x + Math.cos(a) * r),
              y: Math.round(hq.y + Math.sin(a) * r),
              facing: 0,
            });
          }
        });
        window.__serfMatch.send(commands);
      },
      {list, ring0, hq},
    );
  await phase('place sites');
  await place(types.slice(0, 6), 0);
  await sleep(4000);
  await phase('instant build on');
  await admin(1, 0, 0);
  await place(types.slice(6), 6);
  await sleep(6000);

  // Every building of ours, selected one after another, each paused and
  // resumed.
  const own = await page.evaluate(() =>
    [...window.__serfMatch.mirror.buildings.values()]
      .filter(b => b.owner === 0)
      .map(b => ({id: b.id, x: b.x, y: b.y, type: b.type, state: b.state})),
  );
  console.log(`${own.length} buildings of ours`);
  const seen = new Set();
  for (const b of own) {
    const key = `${b.type}:${b.state}`;
    if (seen.has(key)) continue;
    seen.add(key);
    await phase(`select ${key}`);
    await page.evaluate(b => window.__serfMatch.jump(b.x, b.y, b.id), b);
    await sleep(1200);
    await phase(`watch ${key}`);
    await sleep(2500);
    // By its name: the words it is not showing are laid out unseen.
    const pause = page
      .locator('.building-panel')
      .getByRole('button', {name: /^(Pause|Resume)$/});
    if (await pause.count()) {
      await phase(`pause ${key}`);
      await pause.first().click();
      await sleep(1500);
      await phase(`paused ${key}`);
      await sleep(1500);
      await pause.first().click();
      await sleep(1000);
    }
    await shot(`b${b.type}-${b.state}`);
  }
  await page.keyboard.press('Escape');

  // Weather and the typhoon's countdown, set on the page as the sim would.
  await phase('weather');
  await page.evaluate(async () => {
    const s = await import('/src/ui/store.ts');
    const tick = s.simTick();
    s.setWeather({rain: true, typhoon: null});
    await new Promise(r => setTimeout(r, 1500));
    s.setWeather({
      rain: false,
      typhoon: {
        x: 10,
        y: 10,
        radius: 8,
        atTick: tick + 20 * 120,
        raging: false,
      },
    });
    await new Promise(r => setTimeout(r, 1500));
    s.setWeather({rain: false, typhoon: null});
  });
  await sleep(500);

  // The windows, each page of them, and hover and focus along the top bar.
  for (const name of ['Goods', 'Stats', 'Policies']) {
    await phase(`open ${name}`);
    await page.click(`.topbar button:has-text("${name}")`);
    await sleep(1500);
    await shot(`window-${name}`);
    for (const tab of await page
      .locator('.window:popover-open .pages button')
      .all()) {
      await phase(`${name}: ${await tab.textContent()}`);
      await tab.click();
      await sleep(1000);
    }
    await page.keyboard.press('Escape');
    await sleep(500);
  }
  await phase('hover top bar');
  for (const b of await page.locator('.topbar button:visible').all()) {
    await b.hover({timeout: 2000}).catch(() => {});
    await sleep(150);
  }
  await phase('hover build menu');
  for (const b of await page.locator('.build-menu button:visible').all()) {
    await b.hover({timeout: 2000}).catch(() => {});
    await sleep(60);
  }
  await page.mouse.move(width / 2, height / 2);
  await phase('keyboard focus');
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    await sleep(80);
  }

  // A long run at the fastest speed, through the seasons.
  const until = Date.now() + Number(minutesArg) * 60_000;
  while (Date.now() < until) {
    const season = await page.evaluate(
      () => document.querySelector('.season-name')?.textContent,
    );
    await phase(`play: ${season}`);
    await sleep(5000);
  }
  await shot('end');
}

async function menu() {
  await page.goto(`${BASE}?art=0`);
  await page.waitForSelector('.menu h1');
  await phase('menu');
  await sleep(10_000);
  await shot('menu');
  await phase('menu hover');
  for (const b of await page.locator('.menu button:visible').all()) {
    await b.hover({timeout: 2000}).catch(() => {});
    await sleep(100);
  }
  await phase('menu strength');
  for (const v of ['easy', 'normal', 'hard']) {
    await page
      .selectOption('select[aria-label="Computer strength"]', v)
      .catch(() => {});
    await sleep(300);
  }
  await phase('menu focus');
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    await sleep(80);
  }
  await phase('menu idle');
  await sleep(8000);
}

async function lobby() {
  // Another page hosts and leaves, so that the list gains and loses rows.
  await page.goto(`${BASE}?art=0`);
  await page.waitForSelector('.menu h1');
  await phase('menu, server up');
  await sleep(4000);
  const other = await browser.newPage();
  await other.goto(`${BASE}?art=0`);
  await other.click('button:has-text("Host a game")');
  await phase('a room opens elsewhere');
  await sleep(7000);
  await shot('menu-with-room');
  await other.click('button:has-text("Leave")');
  await phase('the room closes');
  await sleep(7000);
  await phase('host');
  await page.click('button:has-text("Host a game")');
  await page.waitForSelector('.lobby .code');
  await sleep(2000);
  await shot('lobby');
  await phase('copy link');
  await page.click('button:has-text("Copy invite link")');
  await sleep(2500);
  await phase('computer seats');
  const sel = page.locator('.lobby select').first();
  for (const v of ['1', '0']) {
    await sel.selectOption(v).catch(() => {});
    await sleep(800);
  }
  await phase('chat');
  await page.fill('.chat-line', 'hello');
  await page.press('.chat-line', 'Enter');
  await sleep(1000);
  await phase('someone joins');
  const code = (await page.textContent('.lobby .code')).trim();
  await other.goto(`${BASE}?art=0&mp=${code}`);
  await sleep(4000);
  await shot('lobby-two');
  await other.close();
  await phase('someone leaves');
  await sleep(4000);
}

try {
  await {game, menu, lobby}[scene]();
} catch (err) {
  console.error(err);
  await shot('error').catch(() => {});
}
const report = await page.evaluate(() => window.__shift.report());
writeFileSync(
  join(OUT, `shift-${scene}-${size}.json`),
  JSON.stringify(report, null, 1),
);
const total = report.layoutShifts.reduce((s, e) => s + e.value, 0);
console.log(
  `${report.layoutShifts.length} layout-shift entries (total ${total.toFixed(4)}), ${report.moves.length} moved elements`,
);
for (const m of report.moves) {
  console.log(
    `${String(m.count).padStart(4)}  ${m.key}  ${JSON.stringify(m.first.from)} -> ${JSON.stringify(m.first.to)}`,
  );
}
await browser.close();
