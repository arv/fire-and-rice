/**
 * A plain start screen: a new game, the saved games, replays and the map
 * editor. The real one is a later task.
 */
import {For, Show, createResource, createSignal, type JSX} from 'solid-js';
import {render} from 'solid-js/web';
import {HEAD_BYTES} from '../app/fileStore';
import {readReplayVersion} from '../app/replay';
import {deleteReplayFile, listReplayFiles} from '../app/replayStore';
import {goto} from '../app/router';
import {deleteSaveFile, listSaveFiles} from '../app/saveStore';
import {DEFAULT_SEED} from '../protocol/lobby';
import {REPLAY_VERSION} from '../shared/replayVersion';
import {canReadSave} from '../shared/saveVersion';
import {Glyph} from './icons';
import './menu.css';

interface Row {
  name: string;
  /** What to say beside the name. */
  note: string;
  /** This build can open it. */
  readable: boolean;
}

async function saveRows(): Promise<Row[]> {
  return (await listSaveFiles()).map(file => {
    const readable = file.world === undefined || canReadSave(file.world);
    const seats = file.meta?.opponents;
    return {
      name: file.name,
      readable,
      note: !readable
        ? 'From another version'
        : seats
          ? `${seats} computer ${seats === 1 ? 'seat' : 'seats'}`
          : '',
    };
  });
}

async function replayRows(): Promise<Row[]> {
  return Promise.all(
    (await listReplayFiles()).map(async file => {
      const head = await file.file.slice(0, HEAD_BYTES).text();
      const readable = readReplayVersion(head) === REPLAY_VERSION;
      return {
        name: file.name,
        readable,
        note: readable ? '' : 'From another version',
      };
    }),
  );
}

function Shelf(props: {
  title: string;
  rows: Row[] | undefined;
  open(name: string): void;
  remove(name: string): void;
}): JSX.Element {
  return (
    <Show when={props.rows?.length}>
      <section>
        <h2>{props.title}</h2>
        <ul>
          <For each={props.rows}>
            {row => (
              <li>
                <button
                  class="open"
                  disabled={!row.readable}
                  onClick={() => props.open(row.name)}
                >
                  <span>{row.name}</span>
                  <small>{row.note}</small>
                </button>
                <button
                  aria-label={`Delete ${row.name}`}
                  title="Delete"
                  onClick={() => {
                    if (confirm(`Delete "${row.name}" for good?`)) {
                      props.remove(row.name);
                    }
                  }}
                >
                  <Glyph name="demolish" />
                </button>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

function Menu(): JSX.Element {
  const [seed, setSeed] = createSignal(String(DEFAULT_SEED));
  const [ai, setAi] = createSignal('0');
  const [saves, savesActions] = createResource(saveRows);
  const [replays, replaysActions] = createResource(replayRows);
  const open = (url: string): void => goto(url, {force: true});
  return (
    <main class="menu">
      <h1>Sengoku (working title)</h1>
      <form
        onSubmit={e => {
          e.preventDefault();
          open(`?seed=${encodeURIComponent(seed())}&ai=${ai()}`);
        }}
      >
        <label>
          Seed{' '}
          <input
            value={seed()}
            size={8}
            inputmode="numeric"
            onInput={e => setSeed(e.currentTarget.value)}
          />
        </label>
        <label>
          Computer seats{' '}
          <select value={ai()} onChange={e => setAi(e.currentTarget.value)}>
            <For each={['0', '1', '2', '3']}>
              {n => <option value={n}>{n}</option>}
            </For>
          </select>
        </label>
        <button type="submit">New game</button>
        <button type="button" onClick={() => open('?editor')}>
          Map editor
        </button>
      </form>
      <Shelf
        title="Saved games"
        rows={saves()}
        open={name => open(`?load=${encodeURIComponent(name)}`)}
        remove={name =>
          void deleteSaveFile(name).then(() => savesActions.refetch())
        }
      />
      <Shelf
        title="Replays"
        rows={replays()}
        open={name => open(`?replay=${encodeURIComponent(name)}`)}
        remove={name =>
          void deleteReplayFile(name).then(() => replaysActions.refetch())
        }
      />
    </main>
  );
}

let dispose: (() => void) | null = null;

export function mountMenu(): void {
  const root = document.getElementById('menu')!;
  root.style.display = 'block';
  dispose = render(() => <Menu />, root);
}

export function unmountMenu(): void {
  dispose?.();
  dispose = null;
  document.getElementById('menu')!.style.display = 'none';
}
