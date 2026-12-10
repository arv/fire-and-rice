// Drives a match with the mouse locked (input/mouseCapture.ts) and checks
// what the drawn cursor can do: the hit test and hover under it, a tooltip
// opening after its delay and closing when the cursor leaves, the wheel
// scrolling the market's list and not zooming the camera, the wheel over
// the map zooming the camera and scrolling nothing, and the list's
// scrollbar thumb and track working under the drawn cursor, the track
// repeating while held. Exits 1 on the
// first check that fails.
//
//   pnpm dev   (in another shell)
//   xvfb-run -a -s '-screen 0 1280x900x24' node tools/ui/lockedPointer.mjs
//
// Headed, under a display: headless Chromium takes the lock but reports
// every locked movement as zero, so the drawn cursor never moves. Needs
// Playwright where Node can find it (it is not a dependency of the game),
// and the art (synty/). Writes screenshots to LOCKED_OUT (default: the
// system's temporary folder).
import {mkdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const require = createRequire(import.meta.url);
const {chromium} = require('playwright');

const BASE = process.env.BASE ?? 'http://localhost:5173/';
const OUT = process.env.LOCKED_OUT ?? join(tmpdir(), 'serf-locked');
mkdirSync(OUT, {recursive: true});
const sleep = ms => new Promise(r => setTimeout(r, ms));

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  if (!ok) failed++;
}

const browser = await chromium.launch({
  headless: false,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({
  viewport: {width: 1280, height: 800},
  deviceScaleFactor: 2,
});
page.on('pageerror', e => console.log('pageerror', e.message));
// ?capture=window takes the lock without full screen (development only).
await page.goto(`${BASE}?seed=7&players=2&nofog=1&art=0&capture=window`);
await page.waitForFunction(() => window.__serfMatch, null, {timeout: 120_000});
await sleep(2000);

// The real pointer, which only reports movement once locked. Every move
// is relative, so the drawn cursor goes where `to` says.
let real = {x: 640, y: 400};
await page.mouse.move(real.x, real.y);
await page.mouse.move(real.x + 1, real.y + 1);
real = {x: real.x + 1, y: real.y + 1};
await page.mouse.down();
await page.mouse.up();
await page.waitForFunction(() => document.pointerLockElement !== null, null, {
  timeout: 5000,
});
check('the lock is taken', true);

// On a real machine the OS cursor stays frozen where the lock began, and
// the browser still scrolls whatever lies under it. Here the real pointer
// would move along with the drawn one and stand in for it, so the two are
// pulled apart at the window's edges, where the drawn cursor stops and the
// real one goes on: hard left, then hard right. After that the real pointer
// stands about half a window to the left of the drawn one, which over the
// market panel (on the right) puts it over the map: the playtest's case.
for (const dx of [-40, 40]) {
  for (let i = 1; i <= 40; i++) await page.mouse.move(real.x + dx * i, real.y);
  real = {x: real.x + dx * 40, y: real.y};
}
await sleep(100);

/** Where the drawn cursor points: its sprite's place plus its hotspot. */
const cursorAt = () =>
  page.evaluate(async () => {
    const {cursorArt, cursorNamed} = await import('/src/ui/cursorArt.ts');
    const el = [...document.querySelectorAll('div[aria-hidden][popover]')].find(
      d => d.style.transform.startsWith('translate3d'),
    );
    const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(el.style.transform);
    // The sprite in use is the one whose markup is drawn.
    const names = ['default', 'pointer', 'help', 'grab', 'grabbing'];
    const shape =
      names.find(n => cursorNamed(n) && cursorArt(n).svg === el.innerHTML) ??
      'default';
    const [hx, hy] = cursorArt(shape).hot;
    return {x: Number(m[1]) + hx, y: Number(m[2]) + hy};
  });

/** Steer the drawn cursor to (x, y) in small steps, like a hand. */
async function to(x, y) {
  for (let i = 0; i < 3; i++) {
    const at = await cursorAt();
    const dx = x - at.x;
    const dy = y - at.y;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 60));
    for (let s = 1; s <= steps; s++) {
      await page.mouse.move(
        real.x + (dx * s) / steps,
        real.y + (dy * s) / steps,
      );
    }
    real = {x: real.x + dx, y: real.y + dy};
    await sleep(80);
  }
}

const centre = sel =>
  page.evaluate(sel => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return {x: r.x + r.width / 2, y: r.y + r.height / 2};
  }, sel);

/** The page as it looks, the drawn cursor in it. */
const shot = name => page.screenshot({path: join(OUT, `${name}.png`)});

// --- Hover and tooltip ----------------------------------------------------

const BUTTON = '.hud button[interestfor]:not([disabled])';
const target = await page.evaluate(sel => {
  // A button with a tooltip the cursor can reach, from the bottom of the
  // window up: the build menu's, whose tooltip has room above it.
  const all = [...document.querySelectorAll(sel)].sort(
    (a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y,
  );
  for (const b of all) {
    const r = b.getBoundingClientRect();
    if (r.width === 0) continue;
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    if (document.elementFromPoint(x, y)?.closest('button') === b) {
      b.dataset.probe = 'tip';
      // And its neighbour in the same row, the nearest one along.
      const next = all
        .filter(o => o !== b)
        .map(o => ({o, r: o.getBoundingClientRect()}))
        .filter(({r: q}) => q.width > 0 && Math.abs(q.y - r.y) < 4)
        .sort((p, q) => Math.abs(p.r.x - r.x) - Math.abs(q.r.x - r.x))[0];
      if (next === undefined) continue;
      next.o.dataset.probe = 'next';
      const nx = next.r.x + next.r.width / 2;
      return {
        x,
        y,
        tip: b.getAttribute('interestfor'),
        next: {x: nx, y, tip: next.o.getAttribute('interestfor')},
      };
    }
  }
  return null;
}, BUTTON);
check('a HUD button with a tooltip to hover', target !== null);
if (target === null) {
  await browser.close();
  process.exit(1);
}

// When the hover on each probed button began and when its tooltip opened,
// timed in the page: the steering takes time of its own.
await page.evaluate(() => {
  window.__times = {};
  for (const b of document.querySelectorAll('[data-probe]')) {
    const t = (window.__times[b.dataset.probe] = {});
    new MutationObserver(() => {
      if (b.classList.contains('vhover')) t.hover ??= performance.now();
    }).observe(b, {attributeFilter: ['class']});
    document
      .getElementById(b.getAttribute('interestfor'))
      .addEventListener('toggle', e => {
        if (e.newState === 'open') t.open ??= performance.now();
      });
  }
});
const waitedFor = async probe => {
  const t = await page.evaluate(p => window.__times[p], probe);
  return t.open - t.hover;
};
await to(target.x, target.y);
const tipOpen = () =>
  page.evaluate(
    id => document.getElementById(id).matches(':popover-open'),
    target.tip,
  );
check(
  'the hit test hovers the button',
  await page.evaluate(() =>
    document.querySelector('[data-probe="tip"]').classList.contains('vhover'),
  ),
);
await sleep(700);
const firstOpened = await tipOpen();
check('the tooltip opens on hover', firstOpened);
const waited = await waitedFor('tip');
// tooltip.css: interest-delay 400ms, as for the real cursor.
check(
  'after the same delay as the real cursor',
  waited >= 395 && waited < 600,
  `${Math.round(waited)}ms`,
);
const placed = await page.evaluate(id => {
  const tip = document.getElementById(id).getBoundingClientRect();
  const b = document
    .querySelector('[data-probe="tip"]')
    .getBoundingClientRect();
  // Above it, or below where there is no room above (flip-block), with
  // tooltip.css's 8px gap, and level with it across.
  const gap = Math.min(
    Math.abs(b.top - tip.bottom),
    Math.abs(tip.top - b.bottom),
  );
  return {gap, overlaps: tip.right > b.left && tip.left < b.right};
}, target.tip);
check(
  'anchored to its button',
  placed.gap <= 12 && placed.overlaps,
  JSON.stringify(placed),
);
await shot('tooltip-on-hover');

// On to the next button while this tooltip is up: its own comes at once.
await to(target.next.x, target.next.y);
await sleep(300);
const nextWaited = await waitedFor('next');
check(
  "the next button's tooltip comes at once",
  nextWaited < 100,
  `${Math.round(nextWaited)}ms`,
);
check('and replaces the first one', firstOpened && !(await tipOpen()));

await to(900, 330);
// tooltip.css: 150ms to cross a gap, then it goes.
await sleep(400);
check(
  'the tooltip closes when the cursor leaves',
  !(await page.evaluate(
    id => document.getElementById(id).matches(':popover-open'),
    target.next.tip,
  )),
);

// --- The wheel over the map ----------------------------------------------

await page.evaluate(() => {
  window.__wheels = [];
  // Bubbling, so it hears the camera's answer.
  document
    .querySelector('canvas')
    .addEventListener('wheel', e => window.__wheels.push(e.defaultPrevented));
});
await page.mouse.wheel(0, 120);
await sleep(200);
check(
  'the wheel over the map reaches the camera, which takes it',
  (await page.evaluate(() => window.__wheels)).join() === 'true',
);

// --- The market's list ---------------------------------------------------

const hq = await page.evaluate(() => {
  const b = [...window.__serfMatch.mirror.buildings.values()].find(
    b => b.owner === 0 && b.type === 1,
  );
  return {x: b.x, y: b.y};
});
const market = await page.evaluate(async () => {
  const {BUILDING_DEFS} = await import('/src/sim/defs/buildings.ts');
  return BUILDING_DEFS.find(d => d.key === 'market').id;
});
// Instant build, then a market on the first spot round the headquarters
// that takes it.
await page.evaluate(
  ({hq, market}) => {
    const cmds = [{kind: 24, action: 1, arg: 0, count: 0, ...hq}];
    for (let r = 5; r < 14; r += 2) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        cmds.push({
          kind: 10,
          building: market,
          x: Math.round(hq.x + Math.cos(a) * r),
          y: Math.round(hq.y + Math.sin(a) * r),
          facing: 0,
        });
      }
    }
    window.__serfMatch.send(cmds);
  },
  {hq, market},
);
await page.waitForFunction(
  m =>
    [...window.__serfMatch.mirror.buildings.values()].some(
      b => b.owner === 0 && b.type === m,
    ),
  market,
  {timeout: 30_000},
);
await sleep(1500);
await page.evaluate(m => {
  const b = [...window.__serfMatch.mirror.buildings.values()].find(
    b => b.owner === 0 && b.type === m,
  );
  window.__serfMatch.jump(b.x, b.y, b.id);
}, market);
await page.waitForSelector('.hud .trade', {timeout: 10_000});
await sleep(800);

// The Buy page, chosen with the drawn cursor like everything else.
const buyTab = await centre('.hud .trade-tabs label:last-of-type');
await to(buyTab.x, buyTab.y);
await page.mouse.down();
await page.mouse.up();
await sleep(300);
check(
  'the Buy tab takes a locked click',
  await page.evaluate(() => document.querySelector('.hud .tab-buy').checked),
);

const list = await centre('.hud .buys');
await to(list.x, list.y);
await sleep(100);
const before = await page.evaluate(() => {
  const l = document.querySelector('.hud .buys');
  window.__wheels = [];
  return {top: l.scrollTop, room: l.scrollHeight - l.clientHeight};
});
check(
  'the buy list has more than it shows',
  before.room > 0,
  `${before.room}px`,
);
for (let i = 0; i < 3; i++) {
  await page.mouse.wheel(0, 100);
  await sleep(120);
}
await sleep(400);
const after = await page.evaluate(() => ({
  top: document.querySelector('.hud .buys').scrollTop,
  camera: window.__wheels.length,
}));
check(
  'the wheel scrolls the buy list',
  after.top > before.top,
  `${before.top} -> ${after.top}`,
);
check('and does not zoom the camera', after.camera === 0);
// The rows moved under a cursor that did not: what it hovers, and what a
// press there lands on, is the row under it now, as with the real mouse.
const hovered = await page.evaluate(
  ({x, y}) => {
    const under = document.elementFromPoint(x, y);
    const lit = [...document.querySelectorAll('.hud .buys .vhover')];
    return {
      ok: under !== null && under.classList.contains('vhover'),
      under: under?.textContent?.trim().slice(0, 20),
      lit: lit.at(-1)?.textContent?.trim().slice(0, 20),
    };
  },
  await cursorAt(),
);
check(
  'and the hover follows the rows to what is under the cursor now',
  hovered.ok,
  `under ${JSON.stringify(hovered.under)}, lit ${JSON.stringify(hovered.lit)}`,
);
await shot('market-list-scrolled');

// Upward past the top stops there (overscroll-behavior: contain).
for (let i = 0; i < 4; i++) {
  await page.mouse.wheel(0, -100);
  await sleep(60);
}
await sleep(400);
check(
  'back to the top, and the camera still untouched',
  (await page.evaluate(
    () => document.querySelector('.hud .buys').scrollTop,
  )) === 0 && (await page.evaluate(() => window.__wheels.length)) === 0,
);

// --- The market list's scrollbar -----------------------------------------

// Where the bar is, from the list's own boxes, which count in the list's
// own pixels: the HUD is zoomed (hud.css, --scale), the window is not. At
// the top the thumb starts just past the up arrow, which Chromium draws on
// Linux.
const bar = await page.evaluate(() => {
  const l = document.querySelector('.hud .buys');
  const z = l.currentCSSZoom;
  const r = l.getBoundingClientRect();
  const s = getComputedStyle(l);
  const bt = parseFloat(s.borderTopWidth);
  const br = parseFloat(s.borderRightWidth);
  const bl = parseFloat(s.borderLeftWidth);
  const thick = l.offsetWidth - bl - br - l.clientWidth;
  return {
    x: r.right - (br + thick / 2) * z,
    top: r.top + bt * z,
    bottom: r.top + (bt + l.clientHeight) * z,
    thick: thick * z,
  };
});
check('the buy list has a scrollbar', bar.thick > 0, `${bar.thick}px`);
const listTop = () =>
  page.evaluate(() => document.querySelector('.hud .buys').scrollTop);

await to(bar.x, bar.top + bar.thick * 1.2 + 6);
await page.mouse.down();
for (let i = 0; i < 4; i++) {
  await page.mouse.move(real.x, real.y + 10 * (i + 1));
  await sleep(60);
}
real = {x: real.x, y: real.y + 40};
await sleep(150);
const dragged = await listTop();
await page.mouse.up();
await sleep(150);
// The thumb travels a short track for a long list, so the list moves
// further than the hand.
check(
  'dragging the thumb scrolls the list, further than the cursor moved',
  dragged > 40,
  `0 -> ${Math.round(dragged)}`,
);
const afterDrag = await listTop();
check('and the release lets it go', afterDrag === dragged);

// A press on the track below the thumb pages down.
await to(bar.x, bar.bottom - bar.thick * 1.2 - 4);
await page.evaluate(() => {
  window.__clicks = 0;
  document.addEventListener('click', () => window.__clicks++, {capture: true});
});
await page.mouse.down();
await page.mouse.up();
await sleep(300);
const paged = await listTop();
// As natively (measured: a real press on a scrollbar fires the down and
// up events and no click), the press clicks nothing.
check(
  'and clicks nothing',
  (await page.evaluate(() => window.__clicks)) === 0,
  `${await page.evaluate(() => window.__clicks)} clicks`,
);
check(
  'a press on the track pages the list',
  paged > afterDrag,
  `${Math.round(afterDrag)} -> ${Math.round(paged)}`,
);
await shot('market-thumb-dragged');

// Held on the track, it goes on paging, and stops with the release.
await page.evaluate(() => (document.querySelector('.hud .buys').scrollTop = 0));
await sleep(100);
const page1 = await page.evaluate(() =>
  Math.floor(document.querySelector('.hud .buys').clientHeight * 0.875),
);
// Two seconds: the repeat is driven by frames, and the software renderer
// this runs under manages two or three a second.
await page.mouse.down();
await sleep(2000);
await page.mouse.up();
const heldTo = await listTop();
await sleep(300);
check(
  'held on the track, it keeps paging',
  heldTo > page1 * 1.5,
  `0 -> ${Math.round(heldTo)} (a page is ${page1})`,
);
check('and stops on the release', (await listTop()) === heldTo);

await browser.close();
console.log(failed === 0 ? 'all passed' : `${failed} failed`);
console.log(`screenshots in ${OUT}`);
process.exit(failed === 0 ? 0 : 1);
