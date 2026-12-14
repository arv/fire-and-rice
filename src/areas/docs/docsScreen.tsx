import {For, Match, Show, Switch, createSignal, type JSX} from 'solid-js';
import {render} from 'solid-js/web';
import {wantsPrint} from '../../app/printSwitch';
import {backClick, goto} from '../../app/router';
import {BUILDING_DEFS, buildingDef} from '../../sim/defs/buildings';
import {GOOD_DEFS, goodDef} from '../../sim/defs/goods';
import {UNIT_DEFS, unitDef} from '../../sim/defs/units';
import '../../ui/theme.css';
import {Glyph} from '../../ui/icons';
import '../../ui/print-tokens.css';
import {DocLink} from './components';
import './docs.css';
import '../../ui/print-docs.css';
import {IndexPage} from './pages/IndexPage';
import {
  BuildingPage,
  BuildingsPage,
  GoodPage,
  GoodsPage,
  UnitPage,
  UnitsPage,
} from './pages/things';
import {TOPIC_PAGES} from './pages/topics';
import {disposePictures} from './picture';
import {
  TOPICS,
  buildingHref,
  goodHref,
  parseDocsPath,
  topicHref,
  unitHref,
  type DocsRoute,
} from './routes';

/**
 * The guide, at /docs: a civilopedia over the game's own defs.
 *
 * One screen for the whole guide (app/main.ts gives every /docs address the
 * key 'docs'), so a link inside it arrives as onRouteChange and turns the
 * page in place rather than taking the screen down.
 */

/** Every entry, for the side list and the search. */
const ENTRIES: readonly {name: string; href: string; section: string}[] = [
  ...BUILDING_DEFS.map(d => ({
    name: d.name,
    href: buildingHref(d.id),
    section: 'buildings',
  })),
  ...UNIT_DEFS.map(d => ({
    name: d.name,
    href: unitHref(d.id),
    section: 'units',
  })),
  ...GOOD_DEFS.map(d => ({
    name: d.name,
    href: goodHref(d.id),
    section: 'goods',
  })),
  ...TOPICS.map(t => ({name: t.title, href: topicHref(t.key), section: t.key})),
];

const SECTIONS = [
  {key: 'buildings', title: 'Buildings', pages: ['buildings', 'building']},
  {key: 'units', title: 'Units', pages: ['units', 'unit']},
  {key: 'goods', title: 'Goods', pages: ['goods', 'good']},
] as const;

function pageTitle(route: DocsRoute): string {
  switch (route.page) {
    case 'index':
      return 'The Guide';
    case 'buildings':
      return 'Buildings';
    case 'building':
      return buildingDef(route.id).name;
    case 'units':
      return 'Units';
    case 'unit':
      return unitDef(route.id).name;
    case 'goods':
      return 'Goods';
    case 'good':
      return goodDef(route.id).name;
    case 'topic':
      return TOPICS.find(t => t.key === route.key)!.title;
    case 'missing':
      return 'Not found';
  }
}

/** The address of the page a route names, for marking it in the list. */
function hrefOf(route: DocsRoute): string {
  switch (route.page) {
    case 'building':
      return buildingHref(route.id);
    case 'unit':
      return unitHref(route.id);
    case 'good':
      return goodHref(route.id);
    case 'topic':
      return topicHref(route.key);
    case 'missing':
      return route.path;
    case 'index':
      return '/docs';
    default:
      return `/docs/${route.page}`;
  }
}

function Search(): JSX.Element {
  const go = (input: HTMLInputElement): void => {
    const want = input.value.trim().toLowerCase();
    const hit = ENTRIES.find(e => e.name.toLowerCase() === want);
    if (!hit) return;
    input.value = '';
    input.blur();
    goto(hit.href);
  };
  return (
    <form
      class="search"
      role="search"
      onSubmit={e => {
        e.preventDefault();
        go(e.currentTarget.elements.namedItem('q') as HTMLInputElement);
      }}
    >
      <input
        name="q"
        type="search"
        list="docs-entries"
        placeholder="Look up…"
        aria-label="Look up an entry"
        autocomplete="off"
        onChange={e => go(e.currentTarget)}
      />
      <datalist id="docs-entries">
        <For each={ENTRIES}>{e => <option value={e.name} />}</For>
      </datalist>
    </form>
  );
}

function SideList(props: {route: DocsRoute}): JSX.Element {
  const here = (): string => hrefOf(props.route);
  const inSection = (pages: readonly string[]): boolean =>
    pages.includes(props.route.page);
  return (
    <nav class="side" aria-label="Guide">
      <For each={SECTIONS}>
        {s => (
          <div class="group">
            <DocLink
              href={`/docs/${s.key}`}
              class="head"
              current={here() === `/docs/${s.key}`}
            >
              {s.title}
            </DocLink>
            <Show when={inSection(s.pages)}>
              <For each={ENTRIES.filter(e => e.section === s.key)}>
                {e => (
                  <DocLink href={e.href} current={here() === e.href}>
                    {e.name}
                  </DocLink>
                )}
              </For>
            </Show>
          </div>
        )}
      </For>
      <div class="group">
        <DocLink href="/docs" class="head topics" current={here() === '/docs'}>
          How it works
        </DocLink>
        <For each={TOPICS}>
          {t => (
            <DocLink
              href={topicHref(t.key)}
              current={here() === topicHref(t.key)}
            >
              {t.title}
            </DocLink>
          )}
        </For>
      </div>
    </nav>
  );
}

function DocsApp(props: {route: () => DocsRoute}): JSX.Element {
  const keyed = <P extends DocsRoute['page']>(page: P) =>
    (() => {
      const r = props.route();
      return r.page === page ? (r as Extract<DocsRoute, {page: P}>) : null;
    })();
  return (
    <>
      <header class="docs-head">
        <DocLink href="/docs" class="kicker">
          {/* The name in Japanese, as the start menu's cartouche has it:
              ornament only, and shown only in the print (print-docs.css). */}
          <span class="nobori" lang="ja" aria-hidden="true">
            火米
          </span>
          <span>
            <span class="wide">Fire and Rice · </span>The Guide
          </span>
        </DocLink>
        <Search />
        <a href="/" class="back" onClick={backClick}>
          <Glyph name="back" /> Back to the game
        </a>
      </header>
      <div class="docs-body">
        <SideList route={props.route()} />
        <main>
          <Switch>
            <Match when={props.route().page === 'index'}>
              <IndexPage />
            </Match>
            <Match when={props.route().page === 'buildings'}>
              <BuildingsPage />
            </Match>
            <Match when={keyed('building')} keyed>
              {r => <BuildingPage id={r.id} />}
            </Match>
            <Match when={props.route().page === 'units'}>
              <UnitsPage />
            </Match>
            <Match when={keyed('unit')} keyed>
              {r => <UnitPage id={r.id} />}
            </Match>
            <Match when={props.route().page === 'goods'}>
              <GoodsPage />
            </Match>
            <Match when={keyed('good')} keyed>
              {r => <GoodPage id={r.id} />}
            </Match>
            <Match when={keyed('topic')} keyed>
              {r => TOPIC_PAGES[r.key]()}
            </Match>
            <Match when={keyed('missing')} keyed>
              {r => (
                <div class="missing">
                  <h1>Not found</h1>
                  <p>Nothing in the guide answers to “{r.path}”.</p>
                  <DocLink href="/docs">To the guide’s front page</DocLink>
                </div>
              )}
            </Match>
          </Switch>
        </main>
      </div>
    </>
  );
}

export function mountDocs(): {dispose(): void; onRouteChange(): void} {
  const root = document.createElement('div');
  root.id = 'docs';
  // The class is what the woodblock print's sheets name (print-tokens.css),
  // and the look is the one the player chose for the game, as the match
  // reads it: the guide is printed when the match would be.
  root.className = 'docs';
  root.dataset['look'] = wantsPrint() ? 'print' : 'float';
  document.body.appendChild(root);

  const [route, setRoute] = createSignal(parseDocsPath(location.pathname));
  const priorTitle = document.title;
  const retitle = (): void => {
    document.title = `${pageTitle(route())} · Fire and Rice`;
  };
  retitle();
  let lastPath = location.pathname;

  const disposeApp = render(() => <DocsApp route={route} />, root);

  /** Focus the new page's heading, so a keyboard or a screen reader is told
   * the page turned; it takes focus without joining the tab order. */
  const focus = (el: HTMLElement | null): void => {
    if (!el) return;
    el.setAttribute('tabindex', '-1');
    el.focus({preventScroll: true});
  };
  const showAnchor = (): boolean => {
    const el = location.hash
      ? document.getElementById(location.hash.slice(1))
      : null;
    if (!el) return false;
    el.scrollIntoView();
    focus(el);
    return true;
  };
  /** Keep the open page's entry in view in the side list, which scrolls on
   * its own on a desk. */
  const revealEntry = (): void => {
    const side = root.querySelector<HTMLElement>('.side');
    const here = side?.querySelector<HTMLElement>('a[aria-current="page"]');
    if (!side || !here || side.scrollHeight <= side.clientHeight) return;
    const top = here.offsetTop;
    if (top < side.scrollTop || top > side.scrollTop + side.clientHeight - 40) {
      side.scrollTop = top - side.clientHeight / 3;
    }
  };
  showAnchor();
  revealEntry();
  /** A move within the page is the browser's (app/router.ts leaves it be),
   * which scrolls to a place but, back to none, restores only the window's
   * scroll, not the guide's: the page's top is put back here. */
  const onHash = (): void => {
    if (!showAnchor()) root.scrollTop = 0;
  };
  window.addEventListener('hashchange', onHash);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  /** The page turn still running, if any: the guide's leaving cuts it. */
  let turning: ViewTransition | null = null;

  return {
    onRouteChange(): void {
      const turn = (): void => {
        // Left while the turn waited for its frame: the next screen's now.
        if (!root.isConnected) return;
        // A place on the same page keeps the page: a new route object would
        // build it again, picture and all.
        if (location.pathname !== lastPath) {
          setRoute(parseDocsPath(location.pathname));
        }
        retitle();
        if (!showAnchor()) {
          root.scrollTop = 0;
          if (location.pathname !== lastPath) {
            focus(root.querySelector('main h1'));
          }
        }
        lastPath = location.pathname;
        revealEntry();
      };
      // A new page is turned to (docs.css says how); a place on the same
      // page is gone to at once, and so is everything for a player who
      // asks for less motion, or in a browser that cannot turn one.
      if (
        location.pathname !== lastPath &&
        !calm.matches &&
        typeof document.startViewTransition === 'function'
      ) {
        const transition = document.startViewTransition(turn);
        turning = transition;
        const over = (): void => {
          if (turning === transition) turning = null;
        };
        // A turn cut short by the next (skipTransition) rejects these; the
        // page has turned all the same.
        transition.ready.catch(() => {});
        void transition.finished.then(over, over);
      } else {
        turn();
      }
    },
    dispose(): void {
      window.removeEventListener('hashchange', onHash);
      turning?.skipTransition();
      disposeApp();
      disposePictures();
      root.remove();
      document.title = priorTitle;
    },
  };
}
