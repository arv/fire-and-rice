/** The editor's two panels: tools on the left; the map, its seats and the
 * checks on the right. */
import {
  For,
  Index,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  type JSX,
} from 'solid-js';
import {render} from 'solid-js/web';
import {MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen';
import {seatCss} from '../ui/Crest';
import {Info, TipButton} from '../ui/Tooltip';
import {editorToolWords} from '../ui/tooltipText';
import {viewSettings} from '../ui/viewSettings.ts';
import {NEAR, type SiteKind} from './analysis';
import type {EditorHooks, PlayOptions} from './editorScreen';
import {hasMap, listMaps} from './storage';
import {MAX_RADIUS, TOOL_GROUPS} from './tools';
import type {EditorUi} from './uiState';
import '../ui/theme.css';
import './editor.css';
import '../ui/print-tokens.css';
import '../ui/print-editor.css';

const SITE_VIEWS: readonly {kind: SiteKind; name: string}[] = [
  {kind: 'paddy', name: 'Rice paddies'},
  {kind: 'tea', name: 'Tea plantations'},
  {kind: 'harbour', name: 'Harbours'},
  {kind: 'fishery', name: 'Fisheries'},
  {kind: 'ironPit', name: 'Iron-sand pits'},
];

/** A triangle for a warning, a crossed circle for an error. */
function CheckIcon(props: {level: 'error' | 'warning'}): JSX.Element {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.2"
      stroke-linejoin="round"
      aria-label={props.level === 'error' ? 'Error' : 'Warning'}
      role="img"
    >
      <path
        d={
          props.level === 'error'
            ? 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M8.5 8.5l7 7M15.5 8.5l-7 7'
            : 'M12 3.5L22 20.5H2zM12 10v5M12 17.5v.5'
        }
      />
    </svg>
  );
}

const MESSAGE_MS = 6000;

interface Question {
  text: string;
  /** What the button that goes ahead says. */
  go: string;
  onGo: () => void;
}

function Panel(props: {hooks: EditorHooks; ui: EditorUi}): JSX.Element {
  const {ui, hooks} = props;
  const facts = ui.facts;
  /** What the next new or generated map is to be. */
  const [newPlayers, setNewPlayers] = createSignal(facts().players);
  const [newSize, setNewSize] = createSignal(facts().size);
  const [genSeed, setGenSeed] = createSignal(1);
  const [opponents, setOpponents] =
    createSignal<PlayOptions['opponents']>('computer');
  const [playSeed, setPlaySeed] = createSignal(1);
  const [slots, setSlots] = createSignal(listMaps());
  const [question, setQuestion] = createSignal<Question | null>(null);
  let dialog!: HTMLDialogElement;

  const say = (words: string): void => void ui.setMessage(words);
  // What was said fades from the screen in time.
  createEffect(() => {
    if (!ui.message()) return;
    const timer = setTimeout(() => say(''), MESSAGE_MS);
    onCleanup(() => clearTimeout(timer));
  });
  const ask = (next: Question): void => {
    setQuestion(next);
    dialog.returnValue = '';
    dialog.showModal();
  };
  /** Do it, asking first if unsaved work would be lost. */
  const replacing = (action: () => void): void => {
    if (!facts().unsaved) action();
    else {
      ask({
        text: `“${facts().name}” has unsaved changes. Discard them?`,
        go: 'Discard',
        onGo: action,
      });
    }
  };
  const save = (): void => {
    const name = facts().name.trim();
    const go = (): void => {
      say(hooks.save());
      setSlots(listMaps());
    };
    if (name !== facts().slot && hasMap(name)) {
      ask({text: `Replace the saved map “${name}”?`, go: 'Replace', onGo: go});
    } else go();
  };

  return (
    <div
      class="editor"
      classList={{'editor-hidden': ui.hidden()}}
      data-look={viewSettings().look}
    >
      <Index each={ui.labels()}>
        {(at, seat) => (
          <div
            class="editor-start"
            style={{
              'left': `${at().x * 100}%`,
              'top': `${at().y * 100}%`,
              '--seat': seatCss(seat),
            }}
          >
            P{seat + 1}
          </div>
        )}
      </Index>
      <Show when={ui.hidden()}>
        <TipButton
          class="editor-reveal"
          tip={{text: 'Bring the panels back.', shortcut: 'H'}}
          onClick={() => ui.setHidden(false)}
        >
          Show panels
        </TipButton>
      </Show>
      <aside class="editor-tools" aria-label="Tools">
        <h2>Map editor</h2>
        <div class="editor-row">
          <TipButton
            tip={{
              text: 'Zoom out until the whole map is in view.',
              shortcut: '0',
            }}
            onClick={() => hooks.showWholeMap()}
          >
            Whole map
          </TipButton>
          <TipButton
            tip={{
              text: 'Put the panels away to see all of the map. Painting still works.',
              shortcut: 'H',
            }}
            onClick={() => ui.setHidden(true)}
          >
            Hide panels
          </TipButton>
        </div>
        <For each={TOOL_GROUPS}>
          {group => (
            <section>
              <h3>{group.title}</h3>
              <div class="editor-choices">
                <For each={group.choices}>
                  {choice => (
                    <TipButton
                      aria-pressed={ui.choice() === choice}
                      tip={{
                        text: editorToolWords(choice.tool),
                        shortcut: choice.key,
                      }}
                      onClick={() => ui.setChoice(choice)}
                    >
                      {choice.name}
                    </TipButton>
                  )}
                </For>
                <Show when={group.title === 'Height'}>
                  <TipButton
                    tip="Set every height from the painted ground, as a generated map has them: level lowland, gentle hills, steep mountains. It replaces what you sculpted."
                    onClick={() => {
                      hooks.shapeHeights();
                      say(
                        'Heights shaped from the ground. Undo brings yours back.',
                      );
                    }}
                  >
                    Shape all
                  </TipButton>
                </Show>
              </div>
            </section>
          )}
        </For>
        <label class="editor-field">
          <Info
            tip={{
              text: 'How far the brush reaches, in tiles. At one tile, resources are placed exactly instead of scattered.',
              shortcut: '[ ]',
            }}
          >
            Brush
          </Info>
          <input
            aria-label="Brush radius"
            type="range"
            min="0"
            max={MAX_RADIUS}
            value={ui.radius()}
            onInput={e => ui.setRadius(Number(e.currentTarget.value))}
          />
          <output>{ui.radius() === 0 ? '1 tile' : ui.radius()}</output>
        </label>
        <label class="editor-field">
          <Info
            tip={{
              text: 'Repeat each stroke, turned about the middle of the map. With as many turns as seats, moving a start moves them all.',
              shortcut: 'K',
            }}
          >
            Symmetry
          </Info>
          <select
            aria-label="Symmetry"
            value={ui.folds()}
            onChange={e => {
              ui.setFolds(Number(e.currentTarget.value));
              e.currentTarget.blur();
            }}
          >
            <For each={[1, 2, 3, 4]}>
              {n => (
                <option value={n} selected={ui.folds() === n}>
                  {n === 1 ? 'off' : `${n}-fold turn`}
                </option>
              )}
            </For>
          </select>
        </label>
        <label class="editor-field">
          <Info tip="Mark every tile where this building could stand. It needs the right ground, level enough, with a free door.">
            Show room for
          </Info>
          <select
            aria-label="Show room for"
            onChange={e => {
              ui.setSiteView(
                (e.currentTarget.value || null) as SiteKind | null,
              );
              e.currentTarget.blur();
            }}
          >
            <option value="">nothing</option>
            <For each={SITE_VIEWS}>
              {v => <option value={v.kind}>{v.name}</option>}
            </For>
          </select>
        </label>
        <div class="editor-row">
          <TipButton
            tip={{text: 'Take back the last change.', shortcut: 'Ctrl/⌘+Z'}}
            inactive={!facts().canUndo}
            onClick={() => hooks.undo()}
          >
            Undo
          </TipButton>
          <TipButton
            tip={{
              text: 'Bring back what was undone.',
              shortcut: 'Ctrl/⌘+Shift+Z',
            }}
            inactive={!facts().canRedo}
            onClick={() => hooks.redo()}
          >
            Redo
          </TipButton>
        </div>
      </aside>

      <aside class="editor-map" aria-label="Map">
        <section>
          <label class="editor-field">
            <Info tip="The name the map is saved and exported under.">
              Name
            </Info>
            <input
              aria-label="Name"
              maxLength={64}
              value={facts().name}
              onChange={e => hooks.rename(e.currentTarget.value)}
            />
          </label>
          <p class="editor-dim">
            {facts().size}×{facts().size}, {facts().players}{' '}
            {facts().players === 1 ? 'player' : 'players'}.{' '}
            {facts().unsaved
              ? 'Unsaved changes.'
              : facts().slot === null
                ? 'Not saved yet.'
                : 'Saved.'}
          </p>
          <div class="editor-row">
            <TipButton
              id="editor-save"
              tip={{
                text: 'Keep the map under its name, in this browser.',
                shortcut: 'Ctrl/⌘+S',
              }}
              onClick={save}
            >
              Save
            </TipButton>
            <TipButton
              tip="Download the map as a file. This is what a campaign mission loads."
              onClick={() => hooks.exportFile()}
            >
              Export file
            </TipButton>
            <TipButton
              tip="Back to the start screen. The map stays here as a draft."
              onClick={() => hooks.leave()}
            >
              Menu
            </TipButton>
          </div>
          <label class="editor-field">
            <Info tip="Open a map from a file.">Import</Info>
            <input
              aria-label="Import"
              type="file"
              accept=".json"
              onChange={e => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                if (!file) return;
                // So that the same file can be picked again.
                input.value = '';
                replacing(() => {
                  void hooks.importFile(file).then(say);
                });
              }}
            />
          </label>
        </section>

        <details open={slots().length > 0}>
          <summary>Saved maps ({slots().length})</summary>
          <For each={slots()} fallback={<p class="editor-dim">None yet.</p>}>
            {name => (
              <div class="editor-row editor-slot">
                <span
                  class="editor-slot-name"
                  classList={{'editor-current': name === facts().slot}}
                >
                  {name}
                </span>
                <TipButton
                  tip="Open this map in place of the one shown."
                  onClick={() => replacing(() => say(hooks.open(name)))}
                >
                  Open
                </TipButton>
                <TipButton
                  tip="Delete this saved map for good."
                  onClick={() =>
                    ask({
                      text: `Delete the saved map “${name}” for good?`,
                      go: 'Delete',
                      onGo: () => {
                        hooks.remove(name);
                        setSlots(listMaps());
                        say(`Deleted “${name}”.`);
                      },
                    })
                  }
                >
                  Delete
                </TipButton>
              </div>
            )}
          </For>
        </details>

        <details open>
          <summary>Checks ({ui.report().checks.length})</summary>
          <ul class="editor-checks">
            <Index
              each={ui.report().checks}
              fallback={<li>Nothing to report.</li>}
            >
              {item => (
                <li data-level={item().level}>
                  <CheckIcon level={item().level} />
                  <span>{item().text}</span>
                </li>
              )}
            </Index>
          </ul>
          <p class="editor-dim">
            Errors stop a play-test. Warnings do not: a map may be unfair on
            purpose.
          </p>
          <table>
            <caption>Within {NEAR} tiles’ walk of each start</caption>
            <thead>
              <tr>
                <th />
                <Index each={Array(facts().players)}>
                  {(_, seat) => (
                    <th scope="col" style={{'--seat': seatCss(seat)}}>
                      P{seat + 1}
                    </th>
                  )}
                </Index>
              </tr>
            </thead>
            <tbody>
              <Index each={ui.report().metrics}>
                {metric => (
                  <tr>
                    <th scope="row">{metric().name}</th>
                    <Index each={metric().values}>
                      {value => (
                        <td data-short={value() < metric().least || undefined}>
                          {value()}
                        </td>
                      )}
                    </Index>
                  </tr>
                )}
              </Index>
            </tbody>
          </table>
        </details>

        <details open>
          <summary>Seats</summary>
          <label class="editor-field">
            <Info tip="Change how many seats this map has, keeping the ground. Seat 1 stays put and the others start at its turns.">
              Seats
            </Info>
            <select
              aria-label="Seats"
              value={facts().players}
              onChange={e => {
                hooks.setSeats(Number(e.currentTarget.value));
                e.currentTarget.blur();
              }}
            >
              <For each={[1, 2, 3, 4]}>
                {n => (
                  <option value={n} selected={facts().players === n}>
                    {n}
                  </option>
                )}
              </For>
            </select>
          </label>
          <Index each={Array(facts().players)}>
            {(_, seat) => (
              <div class="editor-row editor-slot">
                <i style={{background: seatCss(seat)}} />
                <span class="editor-slot-name">Player {seat + 1}</span>
                <TipButton
                  tip="Bring this seat’s start to the middle of the view. Zoom with the wheel."
                  onClick={() => hooks.showSeat(seat)}
                >
                  Show
                </TipButton>
                <TipButton
                  tip="Make the map symmetric: copy this seat’s share of the ground, turned, onto every other seat’s, and move their starts to match. Exact for 2 and 4 seats, close for 3."
                  inactive={facts().players < 2}
                  onClick={() => {
                    hooks.copySeat(seat);
                    say(`Copied player ${seat + 1}’s share to every seat.`);
                  }}
                >
                  Copy to all
                </TipButton>
              </div>
            )}
          </Index>
        </details>

        <details open>
          <summary>Play-test</summary>
          <label class="editor-field">
            <Info tip="Who holds the other seats. You always take player 1.">
              Others
            </Info>
            <select
              aria-label="Others"
              onChange={e =>
                setOpponents(e.currentTarget.value as PlayOptions['opponents'])
              }
            >
              <option value="computer">computer players</option>
              <option value="idle">nobody (they stand idle)</option>
            </select>
          </label>
          <label class="editor-field">
            <Info tip="The match’s dice: the same number plays out the same way.">
              Match seed
            </Info>
            <input
              aria-label="Match seed"
              type="number"
              value={playSeed()}
              onChange={e => setPlaySeed(Number(e.currentTarget.value) | 0)}
            />
          </label>
          <TipButton
            class="editor-play"
            tip="Play on this map. The editor keeps it: choose Map editor on the start screen to come back."
            onClick={() =>
              say(hooks.play({opponents: opponents(), seed: playSeed()}))
            }
          >
            Play
          </TipButton>
        </details>

        <details>
          <summary>New map</summary>
          <label class="editor-field">
            <Info tip="Seats on the new map.">Players</Info>
            <select
              aria-label="New map players"
              onChange={e => {
                const n = Number(e.currentTarget.value);
                setNewPlayers(n);
                setNewSize(MAP_SIZE_BY_SEATS[n]!);
              }}
            >
              <For each={[1, 2, 3, 4]}>
                {n => (
                  <option value={n} selected={newPlayers() === n}>
                    {n}
                  </option>
                )}
              </For>
            </select>
          </label>
          <label class="editor-field">
            <Info tip="Playable tiles across: 80, 92 and 100 for 2, 3 and 4 players. Scenery surrounds them.">
              Side
            </Info>
            <input
              aria-label="Side"
              type="number"
              min={MIN_MAP_SIZE}
              max={MAX_MAP_SIZE}
              step="2"
              value={newSize()}
              onChange={e => setNewSize(Number(e.currentTarget.value))}
            />
          </label>
          <label class="editor-field">
            <Info tip="The number the next map is generated from. It goes up after each.">
              Seed
            </Info>
            <input
              aria-label="Seed"
              type="number"
              value={genSeed()}
              onChange={e => setGenSeed(Number(e.currentTarget.value) | 0)}
            />
          </label>
          <div class="editor-row">
            <TipButton
              tip="Replace this map with a generated one."
              onClick={() =>
                replacing(() => {
                  hooks.generate(newSize(), newPlayers(), genSeed());
                  say(`Generated from seed ${genSeed()}.`);
                  setGenSeed(genSeed() + 1);
                })
              }
            >
              Generate
            </TipButton>
            <TipButton
              tip="Replace this map with an empty one."
              onClick={() =>
                replacing(() => {
                  hooks.newMap(newSize(), newPlayers());
                  say('New blank map.');
                })
              }
            >
              Blank
            </TipButton>
          </div>
        </details>
      </aside>

      <div class="editor-message" role="status">
        {ui.message()}
      </div>

      <dialog
        ref={dialog}
        class="editor-dialog"
        onClose={() => {
          if (dialog.returnValue === 'go') question()?.onGo();
        }}
      >
        <form method="dialog">
          {/* The question takes the focus: a focused button would lay its
              tooltip over it. */}
          <p tabindex={-1} autofocus={true}>
            {question()?.text}
          </p>
          <div class="editor-row">
            <TipButton type="submit" value="cancel" tip="Change nothing.">
              Cancel
            </TipButton>
            <TipButton type="submit" value="go" tip="Go ahead.">
              {question()?.go}
            </TipButton>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export function mountEditorPanel(
  root: HTMLElement,
  hooks: EditorHooks,
  ui: EditorUi,
): () => void {
  return render(() => <Panel hooks={hooks} ui={ui} />, root);
}
