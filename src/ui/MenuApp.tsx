/**
 * A placeholder start screen: a new game, the saved games, replays and the
 * map editor. The real one is a later task.
 */
import {For, Show, createResource, createSignal, type JSX} from 'solid-js';
import {render} from 'solid-js/web';
import {listReplayFiles} from '../app/replayStore';
import {goto} from '../app/router';
import {listSaveFiles} from '../app/saveStore';
import {DEFAULT_SEED} from '../protocol/lobby';

function Menu(): JSX.Element {
  const [seed, setSeed] = createSignal(String(DEFAULT_SEED));
  const [ai, setAi] = createSignal('0');
  const [saves] = createResource(listSaveFiles);
  const [replays] = createResource(listReplayFiles);
  const open = (url: string): void => goto(url, {force: true});
  return (
    <div
      style={{
        'height': '100%',
        'overflow': 'auto',
        'display': 'flex',
        'flex-direction': 'column',
        'align-items': 'center',
        'gap': '14px',
        'padding': '32px 16px',
        'background': '#1b221b',
        'color': '#ede5d0',
      }}
    >
      <h1 style={{margin: 0}}>Sengoku (working title)</h1>
      <p style={{margin: 0, opacity: 0.75}}>The rebuild's foundation.</p>
      <form
        style={{'display': 'flex', 'gap': '10px', 'flex-wrap': 'wrap'}}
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
      </form>
      <button onClick={() => open('?editor')}>Map editor</button>
      <Show when={saves()?.length}>
        <h2 style={{margin: 0}}>Saved games</h2>
        <For each={saves()}>
          {file => (
            <button
              onClick={() => open(`?load=${encodeURIComponent(file.name)}`)}
            >
              {file.name}
            </button>
          )}
        </For>
      </Show>
      <Show when={replays()?.length}>
        <h2 style={{margin: 0}}>Replays</h2>
        <For each={replays()}>
          {file => (
            <button
              onClick={() => open(`?replay=${encodeURIComponent(file.name)}`)}
            >
              {file.name}
            </button>
          )}
        </For>
      </Show>
    </div>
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
