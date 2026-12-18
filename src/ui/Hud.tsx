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
import {healthBand} from '../render/healthBar.ts';
import {buildingDef} from '../sim/defs/buildings';
import {unitDef} from '../sim/defs/units';
import type {UnitTypeId as UnitType} from '../sim/ids/types';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {Alerts} from './Alerts';
import './stack.css';
import {BuildFan} from './BuildFan';
import {BuildingPanel} from './BuildingPanel';
import {PLACEMENT_WORDS, footprintWords, siteWords} from './buildLock';
import {DistributionWindow} from './Distribution';
import {EndScreen, SurrenderDialog} from './EndScreen';
import {countdownLine, deadlineLine, stillPlaying} from './endView';
import type {HudHooks} from './hooks';
import {Glyph, type GlyphName} from './icons';
import {keys} from './keys';
import {Minimap} from './Minimap';
import {MissionBriefing, MissionPanel} from './MissionPanel';
import {coarsePointer, compactScreen} from './screen';
import {SettingsDialog} from './SettingsDialog.tsx';
import {splitAtKey} from './splitAtKey';
import {useMe} from './standing';
import {StatisticsWindow} from './Statistics';
import {
  army,
  bandArm,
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
  simTick,
  underWay,
  unitFaces,
  unitSummary,
  violations,
  type ArmyRow,
  type UnitFace,
  type UnitSummary,
} from './store';
import {Offers} from './Submission';
import {Info, TipButton} from './Tooltip';
import {
  ATTACK_MOVE_WORDS,
  awayWords,
  CHARGE_WORDS,
  COUNTDOWN_WORDS,
  DEADLINE_WORDS,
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
import {WatchPanel} from './WatchPanel';

/** What is done to a button or a spot, in a hint: a finger taps. */
const press = (): string => (coarsePointer() ? 'Tap' : 'Click');

/** The soldiers' abilities, as the card offers them. Volley is armed like
 * an order; the others work on the spot. */
const ABILITIES: readonly {
  kind: UnitType;
  name: string;
  /** Its word under its sign on the orders' slate. */
  short: string;
  glyph: GlyphName;
  key: string;
  help: string;
}[] = [
  {
    kind: UnitTypeId.ashigaru,
    name: 'Spear wall',
    short: 'Wall',
    glyph: 'wall',
    key: SPEAR_WALL_KEY,
    help: SPEAR_WALL_WORDS,
  },
  {
    kind: UnitTypeId.musketeer,
    name: 'Volley',
    short: 'Volley',
    glyph: 'volley',
    key: ORDER_KEYS.volley,
    help: VOLLEY_WORDS,
  },
  {
    kind: UnitTypeId.samurai,
    name: 'Charge',
    short: 'Charge',
    glyph: 'faster',
    key: CHARGE_KEY,
    help: CHARGE_WORDS,
  },
];

function AbilityButton(props: {
  ability: (typeof ABILITIES)[number];
  /** Undefined with none of its kind selected: its place is kept, dimmed. */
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
      class="order-key"
      aria-label={props.ability.name}
      aria-pressed={volley() ? orderMode() === 'volley' : braced()}
      inactive={waiting()}
      classList={{locked: waiting(), absent: !props.row}}
      aria-hidden={props.row ? undefined : 'true'}
      tabindex={props.row ? undefined : -1}
      tip={{
        title: props.ability.name,
        text: volley()
          ? `${props.ability.help} ${row().ammo} shot between them.`
          : props.ability.help,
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
      <KeyedWord word={props.ability.short} shortcut={props.ability.key} />
      {/* The powder carried, in the key's corner. */}
      <Show when={volley() && props.row}>
        <span class="ammo" aria-hidden="true">
          {row().ammo}
        </span>
      </Show>
    </TipButton>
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
      <div class="army" role="group" aria-label="Army">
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
  /** Its word under its sign on the orders' slate. */
  short: string;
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
    short: 'Attack',
    glyph: 'soldier',
    about: ATTACK_MOVE_WORDS,
    hint: press =>
      `${press} a spot to attack-move there, or an enemy to attack it.`,
  },
  {
    mode: 'move',
    name: 'Move',
    short: 'Move',
    glyph: 'move',
    about: MOVE_WORDS,
    hint: press => `${press} a spot to walk there past everything.`,
  },
  {
    mode: 'patrol',
    name: 'Patrol',
    short: 'Patrol',
    glyph: 'patrol',
    about: PATROL_WORDS,
    hint: press => `${press} the far end of the patrol.`,
  },
  {
    mode: 'raid',
    name: 'Raid',
    short: 'Raid',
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

/**
 * The orders for the people selected, on a slate at the foot of the screen,
 * in its middle: each its sign over its word, the orders that go anywhere
 * first, then each selected kind's own. While an order waits for its click,
 * what the click does is said over the slate.
 */
/** An order's name with its key's letter marked where it stands in the
 * word, as the build fan marks a building's; beside the word as a cap if
 * the word has no such letter. */
function KeyedWord(props: {word: string; shortcut: string}): JSX.Element {
  const parts = (): ReturnType<typeof splitAtKey> =>
    splitAtKey(props.word, props.shortcut);
  return (
    <Show
      when={parts()}
      fallback={
        <>
          <span class="word">{props.word}</span>
          <kbd>{props.shortcut}</kbd>
        </>
      }
    >
      {cut => (
        <span class="word">
          {cut()[0]}
          <b class="key">{cut()[1]}</b>
          {cut()[2]}
        </span>
      )}
    </Show>
  );
}

function Orders(props: {orders: NonNullable<HudHooks['orders']>}): JSX.Element {
  const hint = (): string | undefined =>
    orderMode() === 'volley'
      ? volleyHint(press())
      : ARMED.find(order => order.mode === orderMode())?.hint(press());
  const soldiers = (): boolean =>
    unitSummary().some(row => unitDef(row.kind).soldier);
  return (
    <div class="order-dock">
      {/* A finger has no Shift and no Escape: Back calls an order off. */}
      <Show when={hint()}>
        {text => (
          <p class="armed-hint">
            {text()}{' '}
            <Show when={coarsePointer()} fallback={<KeysForArmed />}>
              Back calls it off.
            </Show>
          </p>
        )}
      </Show>
      <div class="order-slate" role="group" aria-label="Orders">
        <div class="order-group">
          <For each={ARMED.filter(order => !order.soldiers || soldiers())}>
            {order => (
              <TipButton
                class="order-key"
                aria-label={order.name}
                aria-pressed={orderMode() === order.mode}
                tip={{
                  title: order.name,
                  text: order.about,
                  shortcut: ORDER_KEYS[order.mode],
                }}
                onClick={() =>
                  props.orders.arm(
                    orderMode() === order.mode ? null : order.mode,
                  )
                }
              >
                <Glyph name={order.glyph} />
                <KeyedWord
                  word={order.short}
                  shortcut={ORDER_KEYS[order.mode]}
                />
              </TipButton>
            )}
          </For>
          <Show when={soldiers()}>
            <TipButton
              class="order-key"
              aria-label="Hold"
              tip={{title: 'Hold', text: HOLD_WORDS, shortcut: HOLD_KEY}}
              onClick={() => props.orders.hold()}
            >
              <Glyph name="hold" />
              <KeyedWord word="Hold" shortcut={HOLD_KEY} />
            </TipButton>
          </Show>
          <TipButton
            class="order-key"
            aria-label="Stop"
            tip={{title: 'Stop', text: STOP_WORDS, shortcut: STOP_KEY}}
            onClick={() => props.orders.stop()}
          >
            <Glyph name="stop" />
            <KeyedWord word="Stop" shortcut={STOP_KEY} />
          </TipButton>
        </div>
        {/* With soldiers selected, every kind's ability keeps its place,
            dimmed where none of its kind is selected, so that the last
            musketeer falling moves nothing. */}
        <Show when={soldiers()}>
          <div class="order-group">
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
      </div>
    </div>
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
  createEffect(on([coarsePointer, compactScreen], letGo, {defer: true}));
  window.addEventListener('resize', letGo);
  onCleanup(() => {
    watch.disconnect();
    window.removeEventListener('resize', letGo);
  });
}

/** The people selected, kind by kind: its name and how many, then one box
 * for each, filled to its health, with its rank in pips; a box selects that
 * one alone, or with Shift leaves it out. A selection of one, or a crowd,
 * has no boxes (controls.ts): its kinds show their mean health instead. As
 * tall as the most it has shown since something was selected, so that a
 * selection narrowed to fewer people does not move its head. */
function UnitPanel(props: {hooks: HudHooks}): JSX.Element {
  const faces = (kind: UnitType): UnitFace[] =>
    unitFaces().filter(face => face.kind === kind);
  return (
    <Show when={selectedUnits().length > 0}>
      <aside ref={holdHeight} class="unit-panel" aria-label="Selected people">
        <h2 class="sr-only">{selectedUnits().length} selected</h2>
        <Index each={unitSummary()}>
          {row => (
            <section class="unit-kind">
              <Info
                class="kind-head"
                tip={`${unitWords(row().kind)}\nMean health ${Math.round(row().health01 * 100)}%.`}
              >
                <span class="kind-name">{unitDef(row().kind).name}</span>
                <span class="kind-count">{row().count}</span>
              </Info>
              <Show
                when={faces(row().kind).length > 0}
                fallback={
                  <div class="bar" data-health={healthBand(row().health01)}>
                    <div
                      style={{width: `${Math.round(row().health01 * 100)}%`}}
                    />
                  </div>
                }
              >
                {/* By position, as the army and the groups below: a new
                    health figure keeps the same buttons, and an open
                    tooltip with them. */}
                <ul class="faces">
                  <Index each={faces(row().kind)}>
                    {face => (
                      <li>
                        <TipButton
                          class="face"
                          data-health={healthBand(face().health01)}
                          style={{
                            '--health': `${Math.round(face().health01 * 100)}%`,
                          }}
                          tip={{
                            title: `${unitDef(face().kind).name}, rank ${face().rank}`,
                            text: `${Math.round(face().health01 * 100)}% health. ${press()} to select this one alone${coarsePointer() ? '' : '; Shift-click to leave it out'}.`,
                          }}
                          onClick={e =>
                            props.hooks.onPickUnit(face().id, e.shiftKey)
                          }
                        >
                          <span class="face-rank" aria-hidden="true">
                            {'•'.repeat(face().rank)}
                          </span>
                          <span class="sr-only">
                            {unitDef(face().kind).name}, rank {face().rank},{' '}
                            {Math.round(face().health01 * 100)}% health
                          </span>
                        </TipButton>
                      </li>
                    )}
                  </Index>
                </ul>
              </Show>
            </section>
          )}
        </Index>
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

/** The buttons a finger needs on the map's edge, for what a mouse does
 * with a drag and a keyboard with Escape: draw a band round people, and back
 * out of what is under way. */
function Rail(props: {hooks: HudHooks}): JSX.Element {
  return (
    <Show when={coarsePointer()}>
      <div class="rail" role="group" aria-label="Quick actions">
        {/* A small screen does without the band: a tap selects one, and
            the army's buttons the soldiers. */}
        <Show when={!compactScreen()}>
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
        {/* Always there, so that nothing moves when there is something to
            back out of; a small screen shows it only then, after the army's
            buttons (hud.css). */}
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
            class="group"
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
  // Whichever ends the match first: the time limit's line is null while a
  // countdown runs that will end before it.
  const deadline = createMemo(() => deadlineLine(outcome(), simTick()));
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
          classList={{absent: !countdown() && !deadline()}}
          aria-live="off"
          aria-hidden={countdown() || deadline() ? undefined : 'true'}
        >
          <Info tip={deadline() ? DEADLINE_WORDS : COUNTDOWN_WORDS}>
            <Glyph name="prestige" />
            {deadline() ?? countdown() ?? 'You win by prestige in 0:00'}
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
  return (
    // A mouse press must not leave a button focused, or the next Space
    // would press it again instead of pausing. Tab still focuses. A slider
    // or a field is left its press: without it a slider cannot be dragged.
    <div
      class="hud"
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
      <Show when={builds()}>
        <BuildFan />
      </Show>
      {/* The army and the groups: under the top bar, clear of the open build
          fan. A small screen keeps them on its bottom edge, under the
          thumb. */}
      <Show when={!compactScreen()}>
        <div class="muster">
          <ArmyPanel hooks={props.hooks} />
          <Groups hooks={props.hooks} />
        </div>
      </Show>
      <div class="bottom">
        <Show when={props.hooks.watch}>
          {watch => <WatchPanel watch={watch()} />}
        </Show>
        <div class="bottom-middle">
          <PlacingHint hooks={props.hooks} />
          {/* On the screen's edge, under the thumb. */}
          <div class="edge">
            <Rail hooks={props.hooks} />
            <Show when={compactScreen()}>
              <ArmyPanel hooks={props.hooks} />
            </Show>
          </div>
          <Show when={compactScreen()}>
            <Groups hooks={props.hooks} />
          </Show>
        </div>
      </div>
      <Show when={selectedUnits().length > 0 && props.hooks.orders}>
        {orders => <Orders orders={orders()} />}
      </Show>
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
