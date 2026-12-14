/**
 * The match's interface: the top bar, the build menu, the panel for what is
 * selected, the control groups and the lines of news.
 */
import {
  For,
  Index,
  Show,
  createEffect,
  createMemo,
  on,
  onCleanup,
  type JSX,
} from 'solid-js';
import {ROTATE_KEY} from '../input/buildKeys';
import {
  CHARGE_KEY,
  HOLD_KEY,
  ORDER_KEYS,
  SEND_OUT_KEY,
  SPEAR_WALL_KEY,
  STOP_KEY,
  type OrderMode,
} from '../input/orders';
import * as NetState from '../protocol/netStateEnum.ts';
import {buildingDef} from '../sim/defs/buildings';
import {unitDef} from '../sim/defs/units';
import type {UnitTypeId as UnitType} from '../sim/ids/types';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {Alerts} from './Alerts';
import './stack.css';
import {BuildingPanel} from './BuildingPanel';
import {PLACEMENT_WORDS, footprintWords, siteWords} from './buildLock';
import {BuildMenu} from './BuildMenu';
import {DistributionWindow} from './Distribution';
import {EndScreen, SurrenderDialog} from './EndScreen';
import {countdownLine, stillPlaying} from './endView';
import type {HudHooks} from './hooks';
import {Glyph, type GlyphName} from './icons';
import {keys} from './keys';
import {Minimap} from './Minimap';
import {MissionBriefing, MissionPanel} from './MissionPanel';
import {coarsePointer, compactScreen} from './screen';
import {SettingsDialog} from './SettingsDialog.tsx';
import {useMe} from './standing';
import {StatisticsWindow} from './Statistics';
import {
  army,
  bandArm,
  buildChord,
  buildOpen,
  debugLines,
  groupChips,
  myPlayerId,
  netStatus,
  notice,
  orderMode,
  outcome,
  placing,
  placingPin,
  placingProblem,
  rotatePlacing,
  players,
  selectedUnits,
  setBuildOpen,
  simTick,
  underWay,
  unitFaces,
  unitSummary,
  violations,
  type ArmyRow,
  type UnitSummary,
} from './store';
import {Offers} from './Submission';
import {Info, TipButton} from './Tooltip';
import {
  ATTACK_MOVE_WORDS,
  awayWords,
  CHARGE_WORDS,
  COUNTDOWN_WORDS,
  HOLD_WORDS,
  MOVE_WORDS,
  PATROL_WORDS,
  RAID_WORDS,
  riceWords,
  SEND_OUT_WORDS,
  SPEAR_WALL_WORDS,
  STOP_WORDS,
  unitWords,
  VOLLEY_WORDS,
} from './tooltipText';
import {TopBar} from './TopBar';
import {offerNews, offersTo} from './vassalView';
import {viewSettings} from './viewSettings.ts';
import {WatchPanel} from './WatchPanel';

/** What is done to a button or a spot, in a hint: a finger taps. */
const press = (): string => (coarsePointer() ? 'Tap' : 'Click');

/** The soldiers' abilities, as the card offers them. Volley is armed like
 * an order; the others work on the spot. */
const ABILITIES: readonly {
  kind: UnitType;
  name: string;
  glyph: GlyphName;
  key: string;
  help: string;
}[] = [
  {
    kind: UnitTypeId.ashigaru,
    name: 'Spear wall',
    glyph: 'wall',
    key: SPEAR_WALL_KEY,
    help: SPEAR_WALL_WORDS,
  },
  {
    kind: UnitTypeId.musketeer,
    name: 'Volley',
    glyph: 'volley',
    key: ORDER_KEYS.volley,
    help: VOLLEY_WORDS,
  },
  {
    kind: UnitTypeId.samurai,
    name: 'Charge',
    glyph: 'faster',
    key: CHARGE_KEY,
    help: CHARGE_WORDS,
  },
];

function AbilityButton(props: {
  ability: (typeof ABILITIES)[number];
  /** Undefined with none of its kind selected: its place is kept, unseen. */
  row: UnitSummary | undefined;
  orders: NonNullable<HudHooks['orders']>;
}): JSX.Element {
  const row = (): UnitSummary =>
    props.row ?? {
      kind: props.ability.kind,
      count: 0,
      health01: 0,
      active: 0,
      ready: 0,
      ammo: 0,
    };
  const kind = (): UnitType => props.ability.kind;
  const volley = (): boolean => kind() === UnitTypeId.musketeer;
  const braced = (): boolean =>
    kind() === UnitTypeId.ashigaru && row().active === row().count;
  /** A spear wall can always be set or taken down. */
  const waiting = (): boolean =>
    kind() !== UnitTypeId.ashigaru && row().ready === 0;
  const use = (): void => {
    if (volley()) {
      props.orders.arm(orderMode() === 'volley' ? null : 'volley');
    } else if (kind() === UnitTypeId.ashigaru) props.orders.spearWall();
    else props.orders.charge();
  };
  return (
    <TipButton
      aria-pressed={volley() ? orderMode() === 'volley' : braced()}
      inactive={waiting()}
      classList={{locked: waiting(), absent: !props.row}}
      aria-hidden={props.row ? undefined : 'true'}
      tip={{
        title: props.ability.name,
        text: props.ability.help,
        shortcut: props.ability.key,
        note: waiting()
          ? volley()
            ? 'Nobody can fire now: reloading or out of powder'
            : 'Nobody is ready to charge yet'
          : null,
      }}
      onClick={use}
    >
      <Glyph name={props.ability.glyph} />
      {props.ability.name} <kbd>{props.ability.key}</kbd>
      <Show when={volley()}>
        <span class="faint">{row().ammo} shot</span>
      </Show>
    </TipButton>
  );
}

/** The selected one by one: click for that one alone, Shift to drop it. */
function Portraits(props: {hooks: HudHooks}): JSX.Element {
  return (
    <Show when={unitFaces().length > 0}>
      <ul class="faces">
        {/* By position, as the army and the groups below: a new health
            figure keeps the same buttons, and an open tooltip with them. */}
        <Index each={unitFaces()}>
          {face => (
            <li>
              <TipButton
                tip={{
                  title: `${unitDef(face().kind).name}, rank ${face().rank}`,
                  text: `${Math.round(face().health01 * 100)}% health. ${press()} to select this one alone${coarsePointer() ? '' : '; Shift-click to leave it out'}.`,
                }}
                onClick={e => props.hooks.onPickUnit(face().id, e.shiftKey)}
              >
                <span class="face-name">
                  {unitDef(face().kind).name.slice(0, 3)}
                </span>
                <span class="face-rank">{'▪'.repeat(face().rank)}</span>
                <span class="bar">
                  <span
                    style={{width: `${Math.round(face().health01 * 100)}%`}}
                  />
                </span>
              </TipButton>
            </li>
          )}
        </Index>
      </ul>
    </Show>
  );
}

/** Your soldiers by type and rank. A line selects that type. */
function ArmyPanel(props: {hooks: HudHooks}): JSX.Element {
  const me = useMe();
  const total = (row: ArmyRow): number =>
    row.ranks.reduce((sum, n) => sum + n, 0);
  const ranked = (row: ArmyRow): string =>
    row.ranks
      .map((n, rank) => (rank > 0 && n > 0 ? `${n} at rank ${rank}` : ''))
      .filter(Boolean)
      .join(', ');
  return (
    <Show when={army().rows.length > 0 || army().inside > 0 || army().away > 0}>
      <div class="army panel" role="group" aria-label="Army">
        <TipButton
          tip="Select every soldier of yours outside buildings."
          onClick={() => props.hooks.onSelectArmy()}
        >
          <Glyph name="soldier" />
          Army
        </TipButton>
        {/* Those inside, and the way to send them out: there whether or
            not anyone is inside, so that the row keeps its place. Playback
            only counts them. */}
        <Show
          when={props.hooks.orders}
          fallback={
            <Show when={army().inside > 0}>
              <Info
                class="faint"
                tabindex={-1}
                tip="Soldiers inside your buildings. Open one to see them."
              >
                {army().inside} in buildings
              </Info>
            </Show>
          }
        >
          {orders => (
            <TipButton
              inactive={army().inside === 0}
              tip={{
                title: 'Send out',
                text: SEND_OUT_WORDS,
                shortcut: SEND_OUT_KEY,
                note: army().inside === 0 ? 'Nobody is inside' : null,
              }}
              onClick={() => orders().sendOut()}
            >
              <Glyph name="sendOut" />
              <span class="figure">{army().inside}</span> in buildings{' '}
              <kbd>{SEND_OUT_KEY}</kbd>
            </TipButton>
          )}
        </Show>
        <Index each={army().rows}>
          {row => (
            <TipButton
              tip={{
                title: unitDef(row().kind).name,
                text: `${unitWords(row().kind)}\n${press()} to select all of this kind outside buildings.`,
              }}
              onClick={() => props.hooks.onSelectArmy(row().kind)}
            >
              <span class="figure">{total(row())}</span>{' '}
              {unitDef(row().kind).name}
              <Show when={ranked(row())}>
                <span class="faint"> ({ranked(row())})</span>
              </Show>
            </TipButton>
          )}
        </Index>
        <Show when={(me()?.stipendOwed ?? 0) > 0}>
          <Info
            class="unpaid"
            tabindex={-1}
            tip={riceWords(me()?.stipendOwed ?? 0)}
          >
            <Glyph name="warning" />
            Unpaid: fighting weaker
          </Info>
        </Show>
        <Show when={army().away > 0}>
          <Info
            class="faint"
            tabindex={-1}
            tip="Ashigaru away at the harvest. Back in their buildings in winter."
          >
            {awayWords(army().away)}
          </Info>
        </Show>
      </div>
    </Show>
  );
}

/** The orders that wait for a click, as the card offers them. */
const ARMED: readonly {
  mode: OrderMode;
  name: string;
  glyph: GlyphName;
  /** What the next click or tap does while it is armed. */
  hint: (press: string) => string;
  about: string;
  /** Offered only when soldiers are among those selected. */
  soldiers?: true;
}[] = [
  {
    mode: 'attack',
    name: 'Attack move',
    glyph: 'soldier',
    about: ATTACK_MOVE_WORDS,
    hint: press =>
      `${press} a spot to attack-move there, or an enemy to attack it.`,
  },
  {
    mode: 'move',
    name: 'Move',
    glyph: 'move',
    about: MOVE_WORDS,
    hint: press => `${press} a spot to walk there past everything.`,
  },
  {
    mode: 'patrol',
    name: 'Patrol',
    glyph: 'patrol',
    about: PATROL_WORDS,
    hint: press => `${press} the far end of the patrol.`,
  },
  {
    mode: 'raid',
    name: 'Raid',
    glyph: 'autumn',
    about: RAID_WORDS,
    hint: press => `${press} a rival's rice paddy or store in sight.`,
    soldiers: true,
  },
];

/** What the next click or tap does while a volley is armed. */
const volleyHint = (press: string): string => `${press} the spot to volley.`;

/** What the keys do while an order waits for its click. */
function KeysForArmed(): JSX.Element {
  return (
    <>
      <Show when={orderMode() !== 'volley' && orderMode() !== 'raid'}>
        <kbd>Shift</kbd> queues.{' '}
      </Show>
      <kbd>Esc</kbd> cancels.
    </>
  );
}

function CommandCard(props: {
  orders: NonNullable<HudHooks['orders']>;
}): JSX.Element {
  const hint = (): string | undefined =>
    orderMode() === 'volley'
      ? volleyHint(press())
      : ARMED.find(order => order.mode === orderMode())?.hint(press());
  const soldiers = (): boolean =>
    unitSummary().some(row => unitDef(row.kind).soldier);
  return (
    <>
      {/* With soldiers selected, every kind's ability keeps its place, so
          that the last musketeer falling moves nothing. */}
      <Show when={soldiers()}>
        <div class="actions">
          <For each={ABILITIES}>
            {ability => (
              <AbilityButton
                ability={ability}
                row={unitSummary().find(row => row.kind === ability.kind)}
                orders={props.orders}
              />
            )}
          </For>
        </div>
      </Show>
      <div class="actions">
        <For each={ARMED.filter(order => !order.soldiers || soldiers())}>
          {order => (
            <TipButton
              aria-pressed={orderMode() === order.mode}
              tip={{
                title: order.name,
                text: order.about,
                shortcut: ORDER_KEYS[order.mode],
              }}
              onClick={() =>
                props.orders.arm(orderMode() === order.mode ? null : order.mode)
              }
            >
              <Glyph name={order.glyph} />
              {order.name} <kbd>{ORDER_KEYS[order.mode]}</kbd>
            </TipButton>
          )}
        </For>
        <Show when={soldiers()}>
          <TipButton
            tip={{title: 'Hold', text: HOLD_WORDS, shortcut: HOLD_KEY}}
            onClick={() => props.orders.hold()}
          >
            <Glyph name="hold" />
            Hold <kbd>{HOLD_KEY}</kbd>
          </TipButton>
        </Show>
        <TipButton
          tip={{title: 'Stop', text: STOP_WORDS, shortcut: STOP_KEY}}
          onClick={() => props.orders.stop()}
        >
          <Glyph name="stop" />
          Stop <kbd>{STOP_KEY}</kbd>
        </TipButton>
      </div>
      {/* A finger has no right button, no Shift and no Escape: its tap
          sends, and Back calls an order off. */}
      <div class="faint">
        <Show
          when={hint()}
          fallback={
            <Show
              when={coarsePointer()}
              fallback={
                <>
                  Right-click to send. <kbd>Shift</kbd> queues.{' '}
                  <kbd>{keys('Ctrl+1')}</kbd>…<kbd>9</kbd> makes a group.
                </>
              }
            >
              Tap the ground to send them, or an enemy to attack it.
            </Show>
          }
        >
          {text => (
            <>
              {text()}{' '}
              <Show when={coarsePointer()} fallback={<KeysForArmed />}>
                Back calls it off.
              </Show>
            </>
          )}
        </Show>
      </div>
    </>
  );
}

/**
 * Keeps a box as tall as it has been since it came. What it holds may
 * shrink; the box does not, so that its head, at the foot of the side
 * column, stays where it is. A new layout lets go of it, where the height
 * held would be wrong and could keep the box from shrinking to its room:
 * a resized window, another look, a small screen, or a finger for a mouse.
 */
function holdHeight(box: HTMLElement): void {
  let most = 0;
  const watch = new ResizeObserver(([entry]) => {
    const size =
      getComputedStyle(box).boxSizing === 'border-box'
        ? entry!.borderBoxSize[0]!
        : entry!.contentBoxSize[0]!;
    if (size.blockSize > most) {
      most = size.blockSize;
      box.style.minHeight = `${most}px`;
    }
  });
  // Watched anew, the box reports its own height at once, even one the
  // same as the height held.
  const letGo = (): void => {
    most = 0;
    box.style.minHeight = '';
    watch.unobserve(box);
    watch.observe(box);
  };
  watch.observe(box);
  createEffect(
    on(
      [(): string => viewSettings().look, coarsePointer, compactScreen],
      letGo,
      {defer: true},
    ),
  );
  window.addEventListener('resize', letGo);
  onCleanup(() => {
    watch.disconnect();
    window.removeEventListener('resize', letGo);
  });
}

/** As tall as the most it has shown since something was selected: a
 * selection narrowed to fewer people moves neither its head nor its
 * orders. */
function UnitPanel(props: {hooks: HudHooks}): JSX.Element {
  return (
    <Show when={selectedUnits().length > 0}>
      <aside
        ref={holdHeight}
        class="building-panel unit-panel panel"
        aria-label="Selected people"
      >
        <h2>{selectedUnits().length} selected</h2>
        <ul class="unit-list">
          <Index each={unitSummary()}>
            {row => (
              <li>
                <Info
                  tip={`${unitWords(row().kind)}\nMean health ${Math.round(row().health01 * 100)}%.`}
                >
                  {row().count} × {unitDef(row().kind).name}
                </Info>
                <div class="bar">
                  <div
                    style={{width: `${Math.round(row().health01 * 100)}%`}}
                  />
                </div>
              </li>
            )}
          </Index>
        </ul>
        <Portraits hooks={props.hooks} />
        <Show when={props.hooks.orders}>
          {orders => <CommandCard orders={orders()} />}
        </Show>
      </aside>
    </Show>
  );
}

function PlacingHint(props: {hooks: HudHooks}): JSX.Element {
  return (
    <Show when={placing()}>
      {type => {
        const def = (): ReturnType<typeof buildingDef> => buildingDef(type());
        return (
          <div class="placing panel" role="status">
            <strong>{def().name}</strong>
            <span class="footprint faint">{footprintWords(def())}</span>
            <span>{siteWords(def())}</span>
            <TipButton
              tip={{
                title: 'Rotate',
                shortcut: ROTATE_KEY,
                text: 'Turn the building a quarter. Drag on its spot to turn it any way. Carriers use its door.',
              }}
              onClick={rotatePlacing}
            >
              <Glyph name="rotate" /> Rotate <kbd>{ROTATE_KEY}</kbd>
            </TipButton>
            {/* What a mouse does with a click, a finger does with a tap on
                the building it has pinned, or here. */}
            <Show when={coarsePointer()}>
              <TipButton
                class="primary"
                inactive={placingPin() === null || placingProblem() !== null}
                tip={{
                  title: 'Build here',
                  text: 'Build where you placed it.',
                }}
                onClick={() => props.hooks.onBuildPinned()}
              >
                <Glyph name="check" /> Build here
              </TipButton>
            </Show>
            {/* One line for both: a refusal takes the hint's place, so the
                panel keeps its height while a drag goes in and out of room. */}
            <span class="note">
              <span class="faint" classList={{hidden: !!placingProblem()}}>
                <Show
                  when={coarsePointer()}
                  fallback={
                    <>
                      Drag turns it. <kbd>Shift</kbd> places several.{' '}
                      <kbd>Esc</kbd> cancels.
                    </>
                  }
                >
                  Tap a spot to try it there. Drag the building to turn it; tap
                  it to build.
                </Show>
              </span>
              <Show when={placingProblem()}>
                {why => (
                  <span class="problem">
                    <Glyph name="warning" />
                    {PLACEMENT_WORDS[why()]}
                  </span>
                )}
              </Show>
              {/* Every refusal, unseen, so that the line is as tall as
                  the longest makes it. */}
              <For each={Object.values(PLACEMENT_WORDS)}>
                {words => (
                  <span class="problem hidden" aria-hidden="true">
                    <Glyph name="warning" />
                    {words}
                  </span>
                )}
              </For>
            </span>
          </div>
        );
      }}
    </Show>
  );
}

/** The buttons a small screen and a finger need on the map's edge. On a
 * small screen the build menu is behind the first. For fingers, what a mouse
 * does with a drag and a keyboard with Escape: draw a band round people, and
 * back out of what is under way. */
function Rail(props: {hooks: HudHooks; builds: boolean}): JSX.Element {
  const menu = (): boolean => compactScreen() && props.builds;
  return (
    <Show when={coarsePointer() || menu()}>
      <div class="rail panel" role="group" aria-label="Quick actions">
        <Show when={menu()}>
          <TipButton
            aria-label="Build menu"
            aria-pressed={buildOpen()}
            tip={{
              title: 'Build',
              text: 'Open the list of buildings.',
            }}
            onClick={() => setBuildOpen(!buildOpen())}
          >
            <Glyph name="build" />
          </TipButton>
        </Show>
        {/* A small screen does without the band: a tap selects one, and
            the army's buttons the soldiers. */}
        <Show when={coarsePointer() && !compactScreen()}>
          <TipButton
            aria-label="Band select"
            aria-pressed={bandArm()}
            tip={{
              title: 'Band select',
              text: 'Then drag a box round your people.',
            }}
            onClick={() => props.hooks.onBand(!bandArm())}
          >
            <Glyph name="band" />
          </TipButton>
        </Show>
        <Show when={coarsePointer()}>
          {/* Always there, so that nothing moves when there is something
              to back out of; a small screen shows it only then, after the
              army's buttons (hud.css). */}
          <TipButton
            class="back"
            aria-label="Back"
            inactive={!underWay()}
            tip={{
              title: 'Back',
              text: 'Close the open menu or order, then the building in hand, then the selection.',
            }}
            onClick={() => props.hooks.onBack()}
          >
            <Glyph name="close" />
          </TipButton>
        </Show>
      </div>
    </Show>
  );
}

function Groups(props: {hooks: HudHooks}): JSX.Element {
  return (
    <div class="groups" role="toolbar" aria-label="Control groups">
      <Index each={groupChips()}>
        {chip => (
          <TipButton
            class="group panel"
            aria-pressed={chip().current}
            tip={{
              title: `Group ${chip().digit}`,
              shortcut: String(chip().digit),
              text: `Select it; click again to go there. ${keys(`Ctrl+${chip().digit}`)} sets the group, ${keys(`Shift+${chip().digit}`)} adds the selected people.`,
            }}
            onClick={() => props.hooks.onGroup(chip().digit)}
          >
            <kbd>{chip().digit}</kbd>
            <Show
              when={chip().building}
              fallback={
                <>
                  <Glyph name="people" />
                  <span class="figure">{chip().count}</span>
                </>
              }
            >
              {type => <span>{buildingDef(type()).name}</span>}
            </Show>
          </TipButton>
        )}
      </Index>
    </div>
  );
}

/** What to say about the connection; nothing while it is fine. */
function netTrouble(): string | null {
  const status = netStatus();
  if (!status || status.state === NetState.ok) return null;
  return status.state === NetState.gone
    ? status.message
    : 'Connection lost. Reconnecting…';
}

function News(props: {hooks: HudHooks}): JSX.Element {
  const offered = createMemo(() => offersTo(players(), myPlayerId()));
  const countdown = createMemo(() =>
    countdownLine(outcome(), myPlayerId(), simTick()),
  );
  return (
    <div class="news" aria-live="polite">
      <MissionPanel />
      {/* The cards announce nothing themselves: this one line does. */}
      <For each={offered()}>
        {from => (
          <p class="sr-only">
            {offerNews(from, myPlayerId())} Actions available.
          </p>
        )}
      </For>
      {/* Its line kept, unseen, from the start of any match that prestige
          can win, so that the notices under it stay put as a countdown
          starts and ends. The news line announces it; this one only keeps
          the time. */}
      <Show when={outcome() && !outcome()!.conquestOnly}>
        <div
          class="panel countdown"
          classList={{absent: !countdown()}}
          aria-live="off"
          aria-hidden={countdown() ? undefined : 'true'}
        >
          <Info tip={COUNTDOWN_WORDS}>
            <Glyph name="prestige" />
            {countdown() ?? 'You win by prestige in 0:00'}
          </Info>
        </div>
      </Show>
      <div class="offers" aria-live="off">
        <Offers hooks={props.hooks} />
      </div>
      {/* Above the cards and its line kept from the start, so that it
          stays put as the cards come and go, and they as it does. Keyed,
          so each new line is a new element and fades on its own. */}
      <div class="notice-line stack">
        <Show when={notice()} keyed>
          {line => <div class="panel notice">{line}</div>}
        </Show>
        <div class="panel sizer" aria-hidden="true">
          &nbsp;
        </div>
      </div>
      <Alerts hooks={props.hooks} />
      <Show when={netTrouble()}>
        {line => (
          <div class="panel" role="alert">
            {line()}
          </div>
        )}
      </Show>
      <Show when={violations().length > 0 || debugLines().length > 0}>
        <div class="panel debug">
          <For each={violations().slice(0, 5)}>
            {v => <div class="violation">{v}</div>}
          </For>
          <For each={debugLines()}>{line => <div>{line}</div>}</For>
        </div>
      </Show>
    </div>
  );
}

export function Hud(props: {hooks: HudHooks}): JSX.Element {
  const playing = createMemo(() =>
    stillPlaying(outcome(), players(), myPlayerId()),
  );
  const builds = (): boolean => !!props.hooks.onCommand && playing();
  /** A small screen keeps the map clear: the menu opens when asked for, by
   * its button or by the build key. */
  const menuShown = (): boolean =>
    builds() && (!compactScreen() || buildOpen() || buildChord() !== null);
  return (
    // A mouse press must not leave a button focused, or the next Space
    // would press it again instead of pausing. Tab still focuses. A slider
    // or a field is left its press: without it a slider cannot be dragged.
    <div
      class="hud"
      data-look={viewSettings().look}
      data-touch={coarsePointer() ? '' : undefined}
      data-compact={compactScreen() ? '' : undefined}
      onMouseDown={e => {
        if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
      }}
    >
      <TopBar hooks={props.hooks} />
      <DistributionWindow hooks={props.hooks} />
      <StatisticsWindow />
      <News hooks={props.hooks} />
      <div class="side">
        <BuildingPanel hooks={props.hooks} />
        <UnitPanel hooks={props.hooks} />
        {/* A small screen is the map alone. */}
        <Show when={!compactScreen()}>
          <Minimap source={props.hooks.minimap} />
        </Show>
      </div>
      <div class="bottom">
        <Show when={menuShown()}>
          <BuildMenu />
        </Show>
        <Show when={props.hooks.watch}>
          {watch => <WatchPanel watch={watch()} />}
        </Show>
        <div class="bottom-middle">
          <PlacingHint hooks={props.hooks} />
          {/* On the screen's edge, under the thumb. */}
          <div class="edge">
            <Rail hooks={props.hooks} builds={builds()} />
            <ArmyPanel hooks={props.hooks} />
          </div>
          <Groups hooks={props.hooks} />
        </div>
      </div>
      <Show when={builds()}>
        <SurrenderDialog hooks={props.hooks} />
      </Show>
      {/* For whoever watches a replay or a finished match too. */}
      <SettingsDialog />
      <MissionBriefing hooks={props.hooks} />
      <EndScreen hooks={props.hooks} />
    </div>
  );
}
