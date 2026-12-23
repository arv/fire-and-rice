/**
 * The build menu: a fan in the screen's lower left corner. The Build seal
 * opens a ring of the five categories, a category a second ring of its
 * buildings, and a building under the pointer grows a head that says what
 * it does, costs and needs. A mission shows only its own buildings; a
 * category it leaves empty is unlit and does not open. The letter in gold
 * in a building's name is its key in the build chord (ui/buildKeys.ts),
 * and the head spells the whole chord.
 *
 * A mouse lights a blade at once and brings its head out when it rests
 * there; a click builds. A finger's first tap brings the head out, and a
 * second on the same blade builds.
 *
 * What is drawn is one SVG, redrawn each frame it moves (fan/draw.ts), and
 * the pointer is answered by geometry (fan/shape.ts). A screen reader and
 * the Tab key have the same menu as buttons that are not drawn.
 */
import {
  For,
  Show,
  createEffect,
  createMemo,
  onCleanup,
  onMount,
  untrack,
  type JSX,
} from 'solid-js';
import {clamp} from '../shared/math';
import type {BuildingDef} from '../sim/defs/buildings';
import {goodEntries} from '../sim/defs/goods';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import * as G from '../sim/ids/goodIdEnum.ts';
import type {BuildMenuTab, BuildingTypeId} from '../sim/ids/types';
import {BUILD_TABS, buildKey, buildShortcut} from './buildKeys';
import {
  buildingLock,
  footprintWords,
  menuBuildings,
  siteWords,
} from './buildLock';
import './fan.css';
import {
  draw,
  forgetWidths,
  headLayout,
  type Blade,
  type Cat,
  type HeadLayout,
} from './fan/draw';
import {
  HUB,
  NO_GLIDE,
  bladeSlots,
  catSlot,
  fanScale,
  hit,
  near,
  reach,
  sealInk,
  swapCurve,
  type Glide,
  type Hit,
  type Layout,
  type View,
} from './fan/shape';
import {glyphPaths, goodPaths} from './icons';
import {coarsePointer, finePointer} from './screen';
import {useStanding} from './standing';
import {
  buildChord,
  buildOpen,
  menuTab,
  mission,
  setBuildChord,
  setBuildOpen,
  setMenuTab,
  setPlacing,
} from './store';
import {
  buildingTip,
  buildingBrief,
  chordWords,
  tabTip,
  workerWords,
} from './tooltipText';

const TAB_ICONS: Readonly<Record<BuildMenuTab, readonly string[]>> = {
  [Tab.food]: glyphPaths('food'),
  [Tab.materials]: glyphPaths('build'),
  [Tab.logistics]: goodPaths(G.coin),
  [Tab.military]: glyphPaths('soldier'),
  [Tab.culture]: glyphPaths('tier'),
};

/** How long each motion takes, in ms. */
const OPEN_MS = 170;
const CLOSE_MS = 140;
const UNFOLD_MS = 220;
const FOLD_MS = 130;
/** Folding one category's buildings away for another's. */
const SWAP_MS = 90;
/** The pointer rests this long on a blade before its head comes out; once
 * one is out, the next follows at once for a while. */
const REST_MS = 100;
const WARM_MS = 450;
/** A picked blade flashes this long before the menu closes. */
const FLASH_MS = 110;

const TAP_AGAIN = 'Tap again to place';

/** Whether a press and its release are on the same thing. */
function sameHit(a: Hit | null, b: Hit): boolean {
  if (a?.kind !== b.kind) return false;
  return a.kind === 'seal' || b.kind === 'seal' || a.index === b.index;
}

export function BuildFan(): JSX.Element {
  const standing = useStanding();
  // Apart, so that the objectives' progress does not redo the lists.
  const missionId = createMemo(() => mission()?.id);
  const defs = createMemo(() =>
    BUILD_TABS.map(({tab}) => menuBuildings(tab, missionId())),
  );
  // As one string: the seat's standing is made anew far more often than a
  // lock changes.
  const locks = createMemo(() =>
    defs()
      .flat()
      .map(d => buildingLock(d, standing()) ?? '')
      .join('\n'),
  );
  const cats = createMemo((): Cat[] => {
    locks();
    const seat = untrack(standing);
    return defs().map((list, k) => ({
      icon: TAB_ICONS[BUILD_TABS[k]!.tab],
      blades: list.map((def): Blade => ({
        name: def.name,
        key: buildKey(def.id),
        chord: buildShortcut(def.id).join(' '),
        lock: buildingLock(def, seat),
        cost: goodEntries(def.cost).map(([g, n]) => [goodPaths(g), n]),
        words: [buildingBrief(def.id), workerWords(def)],
        site: `${siteWords(def)} · ${footprintWords(def)}`,
      })),
    }));
  });
  /** The open category's place among the five, or -1 while the buildings
   * are folded away. */
  const chosen = (): number => BUILD_TABS.findIndex(t => t.tab === menuTab());

  // ——— What the pointer is doing. Not signals: only the next frame reads
  // them. ———
  /** The blade and the category under the pointer, or -1. */
  let over = -1;
  let overCat = -1;
  /** The blade a finger's first tap has brought the head out of. */
  let pinned = -1;
  let touch = coarsePointer();
  let pressed: {hit: Hit | null; pinned: number} | null = null;
  let picked: {id: BuildingTypeId; until: number} | null = null;
  /** What the Tab key is on, of the seal (-1) and the categories. */
  let focus: number | null = null;
  /** The fan has been taken away: nothing more is drawn or picked. */
  let gone = false;
  let overSince = 0;
  let warmUntil = 0;

  // ——— Where everything is on its way to where it belongs. ———
  let open = 0;
  let closing = false;
  let unfolded = 0;
  let folding = false;
  /** The category whose buildings are drawn. */
  let shown = Math.max(0, untrack(chosen));
  let lit: number[] = [];
  let grown: number[] = [];
  const catLit: number[] = [];
  let glide: Glide = NO_GLIDE;
  let glideLeft = 0;
  let thread: [number, number] = [0, 0];
  let lastOver = -1;

  let svg!: SVGSVGElement;
  let fan!: SVGGElement;
  let ink!: SVGGElement;
  let target!: SVGPathElement;
  /** The fan's size on screen, and the screen in the fan's units. */
  let scale = 1;
  let view: View = {w: 1600, h: 1000};
  /** Where the seal's ink goes, for as much of it as the screen shows. */
  let sealAt: [number, number] = sealInk(HUB, HUB);

  const heads = new Map<string, HeadLayout>();
  const slotsOf = (k: number) =>
    bladeSlots(cats()[k]!.blades.length, catSlot(k, BUILD_TABS.length).mid);
  function headOf(index: number): HeadLayout {
    const b = cats()[shown]!.blades[index]!;
    const note = b.lock ?? (touch && pinned === index ? TAP_AGAIN : null);
    const key = `${shown}:${index}:${note}`;
    let h = heads.get(key);
    if (!h) {
      h = headLayout(b, slotsOf(shown)[index]!, note, finePointer(), view);
      heads.set(key, h);
    }
    return h;
  }

  /** What there is to point at: where things rest, not where they are
   * drawn. */
  function layout(): Layout {
    const k = chosen();
    const blades = k < 0 || k !== shown ? [] : cats()[k]!.blades;
    return {
      open: buildOpen(),
      cats: cats().map(c => c.blades.length > 0),
      blades: blades.length > 0 ? slotsOf(k) : [],
      bare: k < 0,
      locked: blades.map(b => b.lock !== null),
      lit:
        over >= 0 && blades[over]
          ? {index: over, head: headOf(over).head}
          : undefined,
    };
  }

  function paint(): void {
    const k = chosen();
    ink.innerHTML = draw({
      cats: cats(),
      chosen: k,
      shown,
      overCat,
      over: k === shown ? over : -1,
      open,
      closing,
      unfolded,
      folding,
      catLit,
      lit,
      grown,
      glide: [glide[0] * glideLeft, glide[1] * glideLeft, glide[2] * glideLeft],
      thread,
      flash: picked !== null,
      focus,
      caps: (buildChord()?.tab ?? null) === BUILD_TABS[shown]!.tab,
      keys: finePointer(),
      headOf,
      lockIcon: glyphPaths('lock'),
      sealIcon: glyphPaths('build'),
      sealInk: sealAt,
    });
    target.setAttribute('d', reach(layout()));
  }

  let last = 0;
  let running = false;
  function frame(now: number): void {
    if (gone) return;
    const dt = clamp(now - last, 0, 50);
    last = now;
    let moving = false;
    const k = chosen();
    const isOpen = buildOpen();
    const blades = cats()[shown]!.blades;
    const hot = k === shown && blades[over] ? over : -1;

    // The fan and its buildings open and shut at a steady pace along a
    // curve, each its own way round.
    const run = (
      v: number,
      to: number,
      shut: boolean,
      up: number,
      down: number,
    ): [number, boolean] => {
      if (v === to) return [v, shut];
      moving = true;
      const back = to < v;
      if (back !== shut) v = swapCurve(v, back);
      return [
        to > v ? Math.min(to, v + dt / up) : Math.max(to, v - dt / down),
        back,
      ];
    };
    [open, closing] = run(open, isOpen ? 1 : 0, closing, OPEN_MS, CLOSE_MS);
    const swap = isOpen && k >= 0 && k !== shown;
    [unfolded, folding] = run(
      unfolded,
      isOpen && k === shown && open > 0.5 ? 1 : 0,
      folding,
      UNFOLD_MS,
      swap ? SWAP_MS : FOLD_MS,
    );
    if (k >= 0 && k !== shown && unfolded <= 0) {
      shown = k;
      lit = [];
      grown = [];
      moving = true;
    }

    // The thread runs from the chosen category to the blade it lights.
    if (k >= 0) {
      const to =
        hot >= 0 && blades[hot]!.lock === null
          ? slotsOf(shown)[hot]!
          : catSlot(k, BUILD_TABS.length);
      const a0 = near(thread[0], to.a0, dt, 30);
      const a1 = near(thread[1], to.a1, dt, 30);
      if (a0 !== thread[0] || a1 !== thread[1]) moving = true;
      thread = [a0, a1];
    }

    // A head that is out is handed to the next blade the pointer comes to,
    // and glides there.
    if (hot !== lastOver) {
      const from = lastOver;
      lastOver = hot;
      overSince = now;
      if (from >= 0 && hot >= 0 && (grown[from] ?? 0) > 0.3) {
        const a = headOf(from).head;
        const b = headOf(hot).head;
        glide = [
          a.a0 + glide[0] * glideLeft - b.a0,
          a.a1 + glide[1] * glideLeft - b.a1,
          a.end + glide[2] * glideLeft - b.end,
        ];
        glideLeft = 1;
        grown[hot] = grown[from]!;
        grown[from] = 0;
        warmUntil = now + WARM_MS;
      }
    }
    if (glideLeft !== 0) {
      glideLeft = near(glideLeft, 0, dt, 130);
      moving = true;
    }
    const headOut =
      hot >= 0 && (touch || now - overSince > REST_MS || now < warmUntil);
    if (headOut) warmUntil = now + WARM_MS;
    else if (hot >= 0) moving = true;

    if (picked) {
      moving = true;
      if (now > picked.until) {
        const {id} = picked;
        picked = null;
        setPlacing(id);
      }
    }

    const ease = (list: number[], i: number, to: number, ms: number): void => {
      const v = list[i] ?? 0;
      if (v === to) return;
      list[i] = near(v, to, dt, ms);
      moving = true;
    };
    for (let c = 0; c < BUILD_TABS.length; c++) {
      ease(catLit, c, c === k ? 1 : 0, 120);
    }
    for (let i = 0; i < blades.length; i++) {
      const on = i === hot && unfolded >= 1;
      ease(lit, i, on ? 1 : 0, on ? 90 : 110);
      ease(grown, i, on && headOut ? 1 : 0, on && headOut ? 160 : 120);
    }

    paint();
    if (moving) requestAnimationFrame(frame);
    else running = false;
  }
  function kick(): void {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  function fit(): void {
    const box = svg.getBoundingClientRect();
    const zoom = svg.currentCSSZoom || 1;
    const w = box.width / zoom;
    const h = box.height / zoom;
    scale = fanScale(w, h);
    view = {w: w / scale - HUB, h: h / scale - HUB};
    // The seal reaches past the box into the screen's unsafe margin.
    const unit = zoom * scale;
    sealAt = sealInk(
      box.left / unit + HUB,
      (document.documentElement.clientHeight - box.bottom) / unit + HUB,
    );
    fan.setAttribute(
      'transform',
      `translate(${HUB * scale},${h - HUB * scale}) scale(${scale})`,
    );
    heads.clear();
    kick();
  }

  function at(e: PointerEvent): Hit | null {
    const box = svg.getBoundingClientRect();
    const unit = (svg.currentCSSZoom || 1) * scale;
    return hit(
      (e.clientX - box.left) / unit - HUB,
      (box.bottom - e.clientY) / unit - HUB,
      layout(),
    );
  }

  // Whatever is pressed, by a pointer or as a button, ends a half-typed
  // chord.
  function toggle(): void {
    setBuildChord(null);
    setBuildOpen(!buildOpen());
  }
  /** Choosing the open category again folds its buildings away. */
  function pickCat(k: number): void {
    setBuildChord(null);
    if (cats()[k]!.blades.length === 0) return;
    const {tab} = BUILD_TABS[k]!;
    setMenuTab(menuTab() === tab ? null : tab);
  }
  /** The building itself, not its place: the category on screen may be on
   * its way out for another. */
  function pick(def: BuildingDef | undefined): void {
    setBuildChord(null);
    if (!def || picked || buildingLock(def, standing()) !== null) return;
    picked = {id: def.id, until: performance.now() + FLASH_MS};
    kick();
  }

  const onMove = (e: PointerEvent): void => {
    touch = e.pointerType === 'touch';
    const h = at(e);
    target.style.cursor = h ? 'var(--cur-pointer, pointer)' : '';
    // A finger says something only while it is down.
    if (touch && e.buttons === 0) return;
    overCat = h?.kind === 'cat' ? h.index : -1;
    if (h?.kind === 'blade') over = h.index;
    else if (!touch) over = -1;
    kick();
  };
  const onDown = (e: PointerEvent): void => {
    // As a button: the first mouse button alone presses.
    if (e.button !== 0) return;
    touch = e.pointerType === 'touch';
    const h = at(e);
    pressed = {hit: h, pinned};
    if (touch && h?.kind === 'blade') over = h.index;
    kick();
  };
  const onUp = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    const was = pressed;
    pressed = null;
    // A press that began on the map is not the fan's.
    if (!was) return;
    const h = at(e);
    if (!h) {
      setBuildChord(null);
      if (touch) pinned = over = -1;
    } else if (!sameHit(was.hit, h)) {
      // Pressed on one thing and let go on another: a click on neither,
      // which ends a half-typed chord all the same.
      setBuildChord(null);
    } else if (h.kind === 'seal') toggle();
    else if (h.kind === 'cat') pickCat(h.index);
    else if (!touch || was.pinned === h.index) pick(defs()[shown]?.[h.index]);
    else pinned = over = h.index;
    kick();
  };
  const onLeave = (): void => {
    pressed = null;
    if (touch) return;
    over = overCat = -1;
    kick();
  };

  // What the keys and the rest of the HUD change comes here.
  createEffect((before: number) => {
    const k = chosen();
    cats();
    buildChord();
    finePointer();
    if (!buildOpen()) {
      // Shut while a pick still flashes: nothing is picked. And the
      // categories' buttons go with it, without a word to whichever of
      // them had the Tab key.
      picked = null;
      if (focus !== null && focus >= 0) focus = null;
    }
    if (!buildOpen() || k !== before) {
      over = pinned = -1;
      if (k >= 0) {
        const s = catSlot(k, BUILD_TABS.length);
        thread = [s.a0, s.a1];
        glideLeft = 0;
      }
    }
    heads.clear();
    kick();
    return k;
  }, -1);

  onMount(() => {
    const sized = new ResizeObserver(fit);
    sized.observe(svg);
    // Turned end over end, the screen keeps its size but may move its notch
    // to the other side, and the box with it.
    screen.orientation?.addEventListener('change', fit);
    // A face that comes in late changes what every word measures.
    const faces = (): void => {
      forgetWidths();
      heads.clear();
      kick();
    };
    document.fonts.addEventListener('loadingdone', faces);
    onCleanup(() => {
      gone = true;
      picked = null;
      sized.disconnect();
      screen.orientation?.removeEventListener('change', fit);
      document.fonts.removeEventListener('loadingdone', faces);
    });
    fit();
  });

  /** A button nobody sees lights what it stands for while it has focus. */
  const focusBlade = (index: number): void => {
    over = index;
    kick();
  };
  /** The seal and the categories get a gold line round them. */
  const focusOn = (what: number | null): void => {
    focus = what;
    kick();
  };
  const describe = (def: BuildingDef): string => {
    const lock = buildingLock(def, standing());
    return [buildingTip(def, lock).text, lock].filter(Boolean).join('\n');
  };

  return (
    <nav class="build-fan" aria-label="Build">
      {/* What the chord waits for, for a screen reader. */}
      <p class="sr-only" aria-live="polite">
        {chordWords(buildChord())}
      </p>
      <div class="sr-only">
        <button
          aria-expanded={buildOpen()}
          onFocus={() => focusOn(-1)}
          onBlur={() => focusOn(null)}
          onClick={toggle}
        >
          Build
        </button>
        <Show when={buildOpen()}>
          <For each={BUILD_TABS}>
            {({tab, name}, k) => {
              const tip = (): ReturnType<typeof tabTip> =>
                tabTip(tab, missionId());
              return (
                <button
                  aria-pressed={menuTab() === tab}
                  aria-disabled={defs()[k()]!.length === 0}
                  aria-description={[tip().text, tip().note]
                    .filter(Boolean)
                    .join('\n')}
                  onFocus={() => focusOn(k())}
                  onBlur={() => focusOn(null)}
                  onClick={() => pickCat(k())}
                >
                  {name}
                </button>
              );
            }}
          </For>
          <For each={defs()[chosen()]}>
            {(def, i) => (
              <button
                aria-disabled={buildingLock(def, standing()) !== null}
                aria-description={describe(def)}
                onFocus={() => focusBlade(i())}
                onBlur={() => focusBlade(-1)}
                onClick={() => pick(def)}
              >
                {def.name}
              </button>
            )}
          </For>
        </Show>
      </div>
      <svg ref={svg} aria-hidden="true">
        <g ref={fan}>
          <g ref={ink} />
          <path
            ref={target}
            class="reach"
            onPointerMove={onMove}
            onPointerDown={onDown}
            onPointerUp={onUp}
            onPointerLeave={onLeave}
          />
        </g>
      </svg>
    </nav>
  );
}
