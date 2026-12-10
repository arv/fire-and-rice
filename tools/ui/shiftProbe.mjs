// Put on a page before it loads (Playwright's addInitScript, or a CDP
// Page.addScriptToEvaluateOnNewDocument): it records two kinds of shift.
//
// 1. The browser's own `layout-shift` entries. They leave out what moves
//    within half a second of input, so they cannot be the whole story.
// 2. Every button, field and panel of the interface, measured ten times a
//    second: one that is still on the page but has moved or changed size is
//    a shift, whatever caused it. `window.__shift.phase` names what the
//    driver is doing, so each one can be put down to it.
//
// Notices are the one thing let move: a card that goes while the pointer is
// off their column folds away and the cards below slide up into its place
// (alertView.ts). While the column is held, under the pointer or the focus,
// they stay. What moves in a column let go is marked `letGo`; held, it
// counts.
//
// The driver reads `window.__shift.report()`.
(() => {
  const WATCH = [
    '#ui button',
    '#ui .panel',
    '#ui .stat',
    '#ui .season',
    '#ui input',
    '#menu button',
    '#menu input',
    '#menu select',
    '#menu h2',
    '#menu small',
    '#menu p',
    '#loading',
  ].join(',');
  const state = {
    phase: 'load',
    layoutShifts: [],
    moves: [],
  };
  const describe = el => {
    if (!el || el.nodeType !== 1) return String(el?.nodeName ?? el);
    const cls = [...el.classList].join('.');
    const label =
      el.getAttribute('aria-label') ??
      (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 32);
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''} "${label}"`;
  };
  const box = r =>
    [r.x, r.y, r.width, r.height].map(n => Math.round(n * 10) / 10);
  const column = () => document.querySelector('#ui .alerts');
  // Only the cards slide: a column that moved itself was pushed, and what
  // moved with it counts.
  let columnTop = null;
  const columnStill = col => {
    const top = col.getBoundingClientRect().top;
    return columnTop === null || Math.abs(top - columnTop) < 0.6;
  };
  const letGo = el => {
    const col = column();
    return (
      col !== null &&
      el?.nodeType === 1 &&
      el !== col &&
      col.contains(el) &&
      !col.matches(':hover, :focus-within') &&
      columnStill(col)
    );
  };
  try {
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) {
        state.layoutShifts.push({
          t: Math.round(e.startTime),
          phase: state.phase,
          value: +e.value.toFixed(5),
          recentInput: e.hadRecentInput,
          letGo:
            (e.sources ?? []).length > 0 && e.sources.every(s => letGo(s.node)),
          sources: (e.sources ?? []).map(s => ({
            node: describe(s.node),
            from: box(s.previousRect),
            to: box(s.currentRect),
          })),
        });
      }
    }).observe({type: 'layout-shift', buffered: true});
  } catch {}
  const last = new WeakMap();
  // Inside a tooltip or a list that scrolls, things move for reasons of
  // their own.
  const skip = el => el.closest('.tip, [popover]:not(:popover-open)') !== null;
  // A card that rises under the pointer, a list that eases in: motion that
  // a transform makes, on the element or round it, is meant, and moves
  // nothing else. (The browser's layout-shift entries leave it out too.)
  // Only motion a transform makes now: a transform that changed since the
  // last sample, or a transition or animation of one that is running. A
  // transform that stands still, or one only declared, hides nothing.
  const MOVERS = /\b(translate|transform)\b/;
  const moving = e =>
    e.getAnimations().some(a => {
      if (a.playState !== 'running') return false;
      if (a.transitionProperty !== undefined) {
        return MOVERS.test(a.transitionProperty);
      }
      return a.effect
        .getKeyframes()
        .some(k => 'transform' in k || 'translate' in k);
    });
  const transforms = el => {
    const parts = [];
    for (let e = el; e; e = e.parentElement) {
      if (moving(e)) return null;
      const cs = getComputedStyle(e);
      parts.push(`${cs.transform}|${cs.translate}`);
    }
    return parts.join(' ');
  };
  const lastTransforms = new WeakMap();
  const sample = () => {
    for (const el of document.querySelectorAll(WATCH)) {
      if (skip(el)) continue;
      const r = el.getBoundingClientRect();
      const now = box(r);
      const was = last.get(el);
      last.set(el, now);
      const t = transforms(el);
      const tWas = lastTransforms.get(el);
      lastTransforms.set(el, t);
      if (!was) continue;
      // Hidden, or just shown: not a move of something that was there.
      if ((was[2] === 0 && was[3] === 0) || (now[2] === 0 && now[3] === 0))
        continue;
      const d = now.map((n, i) => n - was[i]);
      if (d.every(n => Math.abs(n) < 0.6)) continue;
      if (t === null || tWas === null || t !== tWas) continue;
      state.moves.push({
        t: Math.round(performance.now()),
        phase: state.phase,
        el: describe(el),
        letGo: letGo(el),
        from: was,
        to: now,
      });
    }
    const col = column();
    columnTop = col === null ? null : col.getBoundingClientRect().top;
  };
  setInterval(sample, 100);
  state.sample = sample;
  state.report = () => {
    // The same element moving many times is one finding.
    const byEl = new Map();
    for (const m of state.moves) {
      const key = `${m.phase} | ${m.el.replace(/\d+/g, '#')}`;
      const got = byEl.get(key) ?? {key, count: 0, first: m};
      got.count++;
      byEl.set(key, got);
    }
    return {
      layoutShifts: state.layoutShifts,
      moves: [...byEl.values()],
    };
  };
  window.__shift = state;
})();
