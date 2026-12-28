// Drives the common actions of a match one case at a time, in headless
// Chromium against the dev server, and says how much the interface moved in
// each: the layout-shift entries the browser reports (every one, those just
// after input included: a shift under the hand is still a shift), and what
// shiftProbe.mjs saw move. Notices sliding up in a column let go are
// the design, and are counted apart. Exits non-zero when any case moved, but for the
// cases marked open, which are told apart and named with their reason.
//
//   pnpm dev   (in another shell)
//   node tools/ui/shiftCheck.mjs [case-name-substring ...]
//
// BASE is the dev server (default http://localhost:5173/). LOOK is the HUD's
// look (float, the default, or print). SHIFT_OUT is where
// the report (shift-check.json) and a screenshot of each case go (default:
// the system's temporary folder). Needs Playwright where Node can find it,
// and the art (synty/): the match does not start without it.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const OUT = process.env.SHIFT_OUT ?? join(tmpdir(), 'serf-shift-check');
mkdirSync(OUT, {recursive: true});
const only = process.argv.slice(2);
/** What counts as no shift: the sum of a case's layout-shift scores. */
const TOLERANCE = 0.001;
const probe = readFileSync(
  new URL('./shiftProbe.mjs', import.meta.url),
  'utf8',
);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// The ids the commands are written in (src/sim/ids/*Enum.ts).
const K = {ungarrison: 9, build: 10, assemble: 19, admin: 24};
const ADMIN = {instantBuild: 1, grant: 2, spawn: 3};
const B = {hq: 1, woodcutter: 2, watchtower: 9, fort: 10};
const U = {worker: 2, ashigaru: 5};
const GOOD = {rice: 5, coin: 27};

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({viewport: {width: 1280, height: 800}});
await page.addInitScript(probe);
// The HUD's look (src/account/viewSettings.ts): LOOK=float (the default) or
// print.
if (process.env.LOOK) {
  await page.addInitScript(look => {
    localStorage.setItem('serf-view', JSON.stringify({look}));
  }, process.env.LOOK);
}
page.on('pageerror', err => console.error('page error:', err.message));

await page.goto(`${BASE}?seed=7&players=2&nofog=1&art=0`);
await page.waitForFunction(() => window.__serfMatch, null, {timeout: 180_000});
await page.waitForSelector('.topbar', {timeout: 60_000});
await sleep(3000);

const send = commands =>
  page.evaluate(c => window.__serfMatch.send(c), commands);
/** Sets what the interface shows as the match would: by name, in the page,
 * through the HUD's own store (src/ui/store.ts, src/ui/alertView.ts). */
const ui = (action, arg) =>
  page.evaluate(
    async ([action, arg]) => {
      const s = await import('/src/ui/store.ts');
      const av = await import('/src/ui/alertView.ts');
      const tick = s.simTick();
      const actions = {
        notice: () => s.setNotice(arg),
        // Posted in the page, one after another, so that a card is not
        // past its stay (alerts.css) before the last of them is up: in a
        // software-rendered browser one evaluate can take seconds.
        alerts: () =>
          arg.reduce(
            (before, [title, tone]) =>
              before.then(() => {
                av.postAlert({
                  key: title,
                  title,
                  text: 'Something happened somewhere.',
                  glyph: 'warning',
                  tone,
                  at: undefined,
                });
                return new Promise(r => setTimeout(r, 800));
              }),
            Promise.resolve(),
          ),
        rain: () => s.setWeather({rain: true, typhoon: null}),
        typhoon: () =>
          s.setWeather({
            rain: false,
            typhoon: {
              x: 10,
              y: 10,
              radius: 8,
              atTick: tick + arg * 20,
              raging: false,
            },
          }),
        calm: () => s.setWeather({rain: false, typhoon: null}),
        clearAlerts: () => av.setAlerts([]),
        countdown: () => {
          window.__savedOutcome ??= s.outcome();
          s.setOutcome({
            ...s.outcome(),
            countdownBy: 0,
            countdownEnd: tick + arg * 20,
          });
        },
        noCountdown: () => s.setOutcome(window.__savedOutcome),
        // An offer of submission from these seats (paused: the next frame
        // puts the match's own players back).
        offers: () =>
          s.setPlayers(
            s
              .players()
              .map(p => (p.id === s.myPlayerId() ? {...p, offers: arg} : p)),
          ),
      };
      return actions[action]();
    },
    [action, arg],
  );
const hq = await page.evaluate(() => {
  const b = [...window.__serfMatch.mirror.buildings.values()].find(
    b => b.owner === 0 && b.type === 1,
  );
  return {id: b.id, x: b.x, y: b.y};
});
const admin = (action, arg = 0, count = 0, at = hq) =>
  send([{kind: K.admin, action, arg, count, x: at.x, y: at.y}]);
const mine = type =>
  page.evaluate(
    t =>
      [...window.__serfMatch.mirror.buildings.values()]
        .filter(b => b.owner === 0 && b.type === t && b.state === 1)
        .map(b => ({id: b.id, x: b.x, y: b.y, garrison: b.garrison})),
    type,
  );
const select = b =>
  page.evaluate(b => window.__serfMatch.jump(b.x, b.y, b.id), b);
const deselect = async () => {
  await page.mouse.move(640, 400);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
};
const speed = name => page.click(`button[aria-label="${name}"]`);
const panel = () => page.locator('.building-panel');

/** Builds one of `type` somewhere round the headquarters, instantly. */
async function buildNear(type, ring) {
  const before = (await mine(type)).length;
  const commands = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    commands.push({
      kind: K.build,
      building: type,
      x: Math.round(hq.x + Math.cos(a) * ring),
      y: Math.round(hq.y + Math.sin(a) * ring),
      facing: 0,
    });
  }
  // One at a time, so that only one is placed.
  for (const c of commands) {
    await send([c]);
    await sleep(250);
    if ((await mine(type)).length > before) break;
  }
  return (await mine(type)).at(-1);
}

/** Waits for what a case is meant to show, or fails it: a case whose
 * action did nothing would pass for the wrong reason. */
const see = (selector, text) =>
  page
    .locator(selector)
    .filter(text ? {hasText: text} : {})
    .first()
    .waitFor({state: 'visible', timeout: 30_000})
    .catch(() => {
      throw new Error(`never saw ${selector}${text ? ` "${text}"` : ''}`);
    });
/** Set for each case: a screenshot of the moment it is about. */
let snap = async () => {};
const equip = async () => {
  for (const good of [18, 19, 20]) await admin(ADMIN.grant, good, 3);
};

const cases = [
  {
    name: 'clock and season at 4x',
    async run() {
      const season = await page.textContent('.season-name');
      await speed('4× speed');
      await page.waitForFunction(
        s => document.querySelector('.season-name')?.textContent !== s,
        season,
        {timeout: 60_000},
      );
      await snap();
      await speed('Normal speed');
    },
  },
  {
    name: 'resource counters 1 to 5 digits',
    async run() {
      for (const good of [GOOD.rice, GOOD.coin]) {
        for (const n of [1, 9, 90, 900, 9000]) {
          await admin(ADMIN.grant, good, n);
          await sleep(700);
        }
      }
      await see('.stat', '10');
      await snap();
    },
  },
  {
    name: 'build menu tabs',
    async run() {
      for (const tab of await page.locator('.build-menu .tabs button').all()) {
        await tab.click();
        await sleep(600);
      }
      await page.locator('.build-menu .tabs button').nth(1).click();
      await sleep(400);
    },
  },
  {
    name: 'placing a building',
    async run() {
      await page.locator('.build-menu .tabs button').nth(1).click();
      await page.locator('.build-menu .building-card').first().click();
      await see('.placing');
      // Over the map, where it fits and where it does not.
      for (const [x, y] of [
        [640, 380],
        [300, 300],
        [900, 250],
        [640, 120],
        [200, 600],
      ]) {
        await page.mouse.move(x, y, {steps: 6});
        await sleep(400);
      }
      await page.keyboard.press('r');
      await sleep(300);
      await snap();
      await page.keyboard.press('Escape');
      await sleep(600);
    },
  },
  {
    name: 'selecting and deselecting buildings',
    async run() {
      await admin(ADMIN.instantBuild);
      await sleep(300);
      const wood = await buildNear(B.woodcutter, 7);
      const tower = await buildNear(B.watchtower, 10);
      await admin(ADMIN.instantBuild);
      if (!wood || !tower) throw new Error('nothing was built');
      await sleep(1500);
      for (const b of [hq, wood, tower, hq]) {
        await select(b);
        await see('.building-panel');
        await sleep(1000);
        if (b === tower) await snap();
        await deselect();
        await sleep(800);
      }
    },
  },
  {
    name: 'recruiting soldiers, the queue growing and emptying',
    async run() {
      await equip();
      // Free carriers to arm (soldiers.ts): by now the village is at its
      // cap and every carrier it has is at work.
      await admin(ADMIN.spawn, U.worker, 6);
      await select(hq);
      await see('.building-panel .orders');
      const order = panel().locator('.orders button.order').first();
      for (let i = 0; i < 4; i++) {
        await order.click({force: true});
        await sleep(500);
      }
      await see('.building-panel .orders .count:not(.none)');
      await snap();
      await panel().locator('.orders button.step').first().click({force: true});
      await sleep(600);
      // Let the queue empty, the first soldiers come out and the army bar
      // appear.
      await speed('4× speed');
      await page
        .locator('.building-panel .orders .count:not(.none)')
        .first()
        .waitFor({state: 'hidden', timeout: 60_000});
      await see('.army');
      await speed('Normal speed');
      await sleep(500);
    },
  },
  {
    name: 'recruiting with nothing to arm them with',
    async run() {
      await select(hq);
      await see('.building-panel .orders');
      // Samurai: no swords or horses were given.
      const order = panel().locator('.orders button.order').nth(2);
      for (let i = 0; i < 2; i++) {
        await order.click({force: true});
        await sleep(500);
      }
      await see('.building-panel .note.warn', 'Waiting for');
      await snap();
      for (let i = 0; i < 2; i++) {
        await panel()
          .locator('.orders button.step')
          .nth(2)
          .click({force: true});
        await sleep(400);
      }
      await deselect();
      await sleep(600);
    },
  },
  {
    name: 'selecting and deselecting units',
    async run() {
      await admin(ADMIN.spawn, U.ashigaru, 6);
      await sleep(1500);
      for (let i = 0; i < 2; i++) {
        await page.locator('.army button').first().click();
        await see('.unit-panel');
        await sleep(1000);
        if (i === 0) await snap();
        await deselect();
        await sleep(800);
      }
    },
  },
  {
    name: 'narrowing a selection to one of its portraits',
    // The panel keeps the height it had: neither its head nor its orders
    // move as the selection narrows.
    async run() {
      // A few soldiers of its own, so that it runs alone as well.
      await admin(ADMIN.spawn, U.ashigaru, 4);
      await see('.army');
      await page.locator('.army button').first().click();
      await see('.unit-panel .faces');
      await page.locator('.unit-panel .faces button').first().click();
      await see('.unit-panel h2', '1 selected');
      await sleep(500);
      await snap();
      await deselect();
      await sleep(800);
    },
  },
  {
    name: 'garrison and send all out',
    async run() {
      const [tower] = await mine(B.watchtower);
      if (!tower) throw new Error('no watchtower');
      // Empty, then watched while soldiers armed at the headquarters walk
      // in on their own, and sent out again.
      await send([{kind: K.ungarrison, buildingId: tower.id, count: 16}]);
      await sleep(1500);
      await select(tower);
      await see('.building-panel', 'Garrison');
      await equip();
      await send([
        {kind: K.assemble, buildingId: hq.id, unit: U.ashigaru},
        {kind: K.assemble, buildingId: hq.id, unit: U.ashigaru},
      ]);
      await speed('4× speed');
      // Always there, and inactive while the tower is empty.
      const out = disabled =>
        panel().getByRole('button', {name: 'Send all out', disabled});
      await out(false).waitFor({state: 'visible', timeout: 60_000});
      await speed('Normal speed');
      await sleep(1000);
      await snap();
      await out(false).click();
      await out(true).waitFor({state: 'visible', timeout: 30_000});
      await sleep(1500);
      await deselect();
      await sleep(600);
    },
  },
  {
    name: 'alerts and toasts',
    async run() {
      // From an empty column: a card the match put up before, going away
      // by itself, folds as it is meant to (the next case).
      await ui('clearAlerts');
      await sleep(500);
      await ui('notice', 'Saved.');
      await see('.notice', 'Saved.');
      // The pointer where the first card comes: the column is held from
      // then on, and a card being read stays (alerts.css).
      const col = await page.locator('.alerts').boundingBox();
      await page.mouse.move(col.x + col.width / 2, col.y + 12);
      await ui('alerts', [
        ['Under attack', 'danger'],
        ['Out of rice', 'warn'],
        ['A new tier', 'good'],
      ]);
      await see('.alert', 'A new tier');
      // Held past a card's stay (alerts.css: 20 s), none of them leaves.
      await sleep(21_000);
      const up = await page.locator('.alerts .alert:not(.gone)').count();
      if (up < 3) throw new Error(`held, ${3 - up} of 3 cards left`);
      await ui('notice', 'Saved again, a longer line this time.');
      await sleep(1500);
      await snap();
      // Dismissed one after another, the pointer on the column: each keeps
      // its place, unseen.
      for (let i = 0; i < 2; i++) {
        await page
          .locator('.alerts .alert:not(.gone) .dismiss')
          .first()
          .click();
        await sleep(900);
      }
      await ui('notice', '');
      await sleep(600);
    },
  },
  {
    name: 'alerts folding away once let go',
    // alertView.ts: once the pointer leaves the column, the places of the
    // cards that went fold away and the cards below slide up: the design.
    async run() {
      await page.mouse.move(640, 500);
      await sleep(1500);
      await ui('clearAlerts');
      await sleep(500);
    },
  },
  {
    name: 'weather',
    async run() {
      await ui('rain');
      await see('.weather .rain:not(.sizer)');
      await sleep(800);
      await ui('typhoon', 25);
      await see('.weather [role=alert] .typhoon', 'Typhoon in');
      await snap();
      await sleep(2500);
      await ui('calm');
      await sleep(600);
    },
  },
  {
    name: 'prestige countdown',
    async run() {
      // Paused, so that the match does not put its own outcome back.
      await speed('Pause');
      await ui('countdown', 125);
      await see('.countdown:not(.absent)', 'prestige in 2:05');
      await snap();
      await sleep(1000);
      // From two minutes and more to seconds.
      await ui('countdown', 5);
      await see('.countdown:not(.absent)', 'prestige in 0:05');
      await sleep(1000);
      await ui('noCountdown');
      await sleep(800);
      await speed('Normal speed');
    },
  },
  {
    name: 'offers of submission',
    async run() {
      // A notice and a card up, to be pushed if anything pushes them.
      await speed('Pause');
      await ui('notice', 'Saved.');
      await ui('alerts', [['Out of rice', 'warn']]);
      await see('.alert', 'Out of rice');
      await sleep(800);
      const rival = await page.evaluate(async () => {
        const s = await import('/src/ui/store.ts');
        const rival = s.players().find(p => p.id !== s.myPlayerId());
        if (rival === undefined) throw new Error('no rival to offer');
        return rival.id;
      });
      await ui('offers', [rival]);
      await see('.offer');
      await sleep(800);
      await snap();
      await ui('offers', []);
      await sleep(800);
      await ui('clearAlerts');
      await ui('notice', '');
      await sleep(500);
      await speed('Normal speed');
    },
  },
  {
    name: 'tooltips',
    async run() {
      for (const b of await page.locator('.topbar button:visible').all()) {
        await b.hover({timeout: 2000}).catch(() => {});
        await sleep(250);
      }
      await see('.tip:popover-open');
      for (const b of (
        await page.locator('.build-menu button:visible').all()
      ).slice(0, 12)) {
        await b.hover({timeout: 2000}).catch(() => {});
        await sleep(150);
      }
      await snap();
      await page.mouse.move(640, 400);
      await sleep(500);
    },
  },
  {
    name: 'opening and closing panels',
    async run() {
      for (const name of ['Village', 'Stats', 'Policies']) {
        await page.click(`.topbar button:has-text("${name}")`);
        await sleep(1200);
        for (const tab of await page
          .locator('.window:popover-open .pages button')
          .all()) {
          await tab.click();
          await sleep(500);
        }
        if (name === 'Village') await snap();
        await page.keyboard.press('Escape');
        await sleep(600);
      }
      await page.click('.menu-button');
      await see('.game-menu:popover-open');
      await sleep(700);
      await page.keyboard.press('Escape');
      await sleep(600);
    },
  },
];

const results = [];
for (const c of cases) {
  if (only.length && !only.some(o => c.name.includes(o))) continue;
  await page.evaluate(() => window.__shift.sample());
  const from = await page.evaluate(n => {
    window.__shift.phase = n;
    return window.__shift.layoutShifts.length;
  }, c.name);
  const t0 = Date.now();
  const shot = `${results.length}-${c.name.replace(/\W+/g, '-')}.png`;
  snap = () => page.screenshot({path: join(OUT, shot)});
  let error = null;
  try {
    await c.run();
  } catch (err) {
    error = err.message.split('\n')[0];
    console.error(err.message.split('\n').slice(-8).join('\n'));
  }
  await sleep(600);
  const got = await page.evaluate(
    ([n, from]) => {
      window.__shift.sample();
      window.__shift.phase = `after ${n}`;
      return {
        entries: window.__shift.layoutShifts.slice(from).filter(e => !e.letGo),
        letGo:
          window.__shift.layoutShifts.slice(from).filter(e => e.letGo).length +
          window.__shift.moves.filter(m => m.phase === n && m.letGo).length,
        // What moved, not what only grew or shrank where it stands: a
        // figure's own width is its news. One line per element.
        moves: [
          ...Map.groupBy(
            window.__shift.moves.filter(
              m =>
                m.phase === n &&
                !m.letGo &&
                (Math.abs(m.from[0] - m.to[0]) >= 0.6 ||
                  Math.abs(m.from[1] - m.to[1]) >= 0.6),
            ),
            m => m.el,
          ).values(),
        ].map(all => ({count: all.length, first: all[0]})),
      };
    },
    [c.name, from],
  );
  const score = got.entries.reduce((s, e) => s + e.value, 0);
  results.push({
    name: c.name,
    open: c.open ?? null,
    score,
    error,
    seconds: (Date.now() - t0) / 1e3,
    ...got,
  });
  const moved = score > TOLERANCE || got.moves.length > 0;
  console.log(
    `${error ? 'ERROR' : moved ? (c.open ? 'open ' : 'MOVED') : 'still'}  ${score.toFixed(4).padStart(7)}  ${String(got.moves.length).padStart(3)} moved  ${c.name}${got.letGo ? `  (${got.letGo} notice moves, column let go)` : ''}${error ? `  (error: ${error})` : ''}`,
  );
  const nodes = new Map();
  for (const e of got.entries) {
    for (const s of e.sources) {
      const k = s.node.replace(/\d+/g, '#');
      nodes.set(k, (nodes.get(k) ?? 0) + e.value);
    }
  }
  for (const [n, v] of [...nodes].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
    console.log(`           ${v.toFixed(4)}  ${n}`);
  }
  for (const m of got.moves.slice(0, 12)) {
    console.log(
      `           ${String(m.count).padStart(3)}x ${m.first.el}  ${JSON.stringify(m.first.from)} -> ${JSON.stringify(m.first.to)}`,
    );
  }
}
writeFileSync(join(OUT, 'shift-check.json'), JSON.stringify(results, null, 1));
await browser.close();
const bad = results.filter(
  r => r.error || (!r.open && (r.score > TOLERANCE || r.moves.length > 0)),
);
for (const r of results.filter(r => r.open)) {
  console.log(`open: ${r.name}: ${r.open}`);
}
console.log(
  bad.length
    ? `${bad.length} of ${results.length} cases moved`
    : `all ${results.length} cases still`,
);
process.exit(bad.length ? 1 : 0);
