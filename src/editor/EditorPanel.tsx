/** The editor's tools, as a plain panel. */
import {For, createSignal, type JSX} from 'solid-js';
import {render} from 'solid-js/web';
import {MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen';
import {NODE_DEFS, TERRAIN_DEFS} from '../sim/defs/terrain';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {BrushOptions} from './brush';
import type {EditorHooks, EditorTool} from './editorScreen';
import {listMaps} from './storage';

interface Choice {
  name: string;
  tool: EditorTool;
}

const TOOL_GROUPS: {title: string; choices: Choice[]}[] = [
  {
    title: 'Ground',
    choices: [
      ...TERRAIN_DEFS.map(d => ({
        name: d.id === Terrain.water ? 'River or lake' : d.name,
        tool: {kind: 'terrain' as const, terrain: d.id},
      })),
      {
        name: 'Sea',
        tool: {kind: 'terrain', terrain: Terrain.water, sea: true},
      },
    ],
  },
  {
    title: 'Resources',
    choices: NODE_DEFS.map(d => ({
      name: d.id === Node.none ? 'Erase' : d.name,
      tool: {kind: 'node' as const, node: d.id},
    })),
  },
  {
    title: 'Height',
    choices: [
      {name: 'Raise', tool: {kind: 'height', dir: 1}},
      {name: 'Lower', tool: {kind: 'height', dir: -1}},
      {name: 'Roughen', tool: {kind: 'noise'}},
    ],
  },
  {title: 'Seats', choices: [{name: 'Move start', tool: {kind: 'start'}}]},
];

const row = {'display': 'flex', 'gap': '4px', 'flex-wrap': 'wrap'} as const;

function Panel(props: {hooks: EditorHooks; brush: BrushOptions}): JSX.Element {
  const [tool, setTool] = createSignal('River or lake');
  const [radius, setRadius] = createSignal(props.brush.radius);
  const [folds, setFolds] = createSignal(props.brush.folds);
  const opened = props.hooks.describe();
  const [size, setSize] = createSignal(opened.size);
  const [players, setPlayers] = createSignal(opened.players);
  const [seed, setSeed] = createSignal(1);
  const [name, setName] = createSignal(opened.name);
  const [slots, setSlots] = createSignal(listMaps());
  const [message, setMessage] = createSignal('');
  const brush = (): void =>
    props.hooks.setBrush({radius: radius(), folds: folds()});
  /** The panel follows the map that was just made or opened. */
  const follow = (): void => {
    const map = props.hooks.describe();
    setName(map.name);
    setSize(map.size);
    setPlayers(map.players);
    setFolds(map.players);
    brush();
  };
  return (
    <div
      style={{
        'position': 'absolute',
        'top': '8px',
        'left': '8px',
        'width': '250px',
        'max-height': 'calc(100% - 32px)',
        'overflow': 'auto',
        'display': 'flex',
        'flex-direction': 'column',
        'gap': '6px',
        'padding': '10px',
        'background': 'rgba(16, 20, 16, 0.9)',
        'color': '#ede5d0',
        'font-size': '13px',
        'border-radius': '6px',
        'pointer-events': 'auto',
      }}
    >
      <strong>Map editor</strong>
      <For each={TOOL_GROUPS}>
        {group => (
          <div style={row}>
            <span style={{width: '100%', opacity: 0.7}}>{group.title}</span>
            <For each={group.choices}>
              {choice => (
                <button
                  aria-pressed={tool() === choice.name}
                  disabled={tool() === choice.name}
                  onClick={() => {
                    setTool(choice.name);
                    props.hooks.setTool(choice.tool);
                  }}
                >
                  {choice.name}
                </button>
              )}
            </For>
          </div>
        )}
      </For>
      <label>
        Brush radius {radius()}
        <input
          type="range"
          min="1"
          max="12"
          value={radius()}
          onInput={e => {
            setRadius(Number(e.currentTarget.value));
            brush();
          }}
        />
      </label>
      <label>
        Symmetry{' '}
        <select
          onChange={e => {
            setFolds(Number(e.currentTarget.value));
            brush();
          }}
        >
          <For each={[1, 2, 3, 4]}>
            {n => (
              <option value={n} selected={folds() === n}>
                {n === 1 ? 'off' : `${n}-fold turn`}
              </option>
            )}
          </For>
        </select>
      </label>
      <div style={row}>
        <button onClick={() => props.hooks.undo()}>Undo</button>
        <button onClick={() => props.hooks.redo()}>Redo</button>
      </div>
      <div style={row}>
        <label>
          Players{' '}
          <select
            onChange={e => {
              const n = Number(e.currentTarget.value);
              setPlayers(n);
              setSize(MAP_SIZE_BY_SEATS[n]!);
            }}
          >
            <For each={[1, 2, 3, 4]}>
              {n => (
                <option value={n} selected={players() === n}>
                  {n}
                </option>
              )}
            </For>
          </select>
        </label>
        <label>
          Side{' '}
          <input
            type="number"
            min={MIN_MAP_SIZE}
            max={MAX_MAP_SIZE}
            step="2"
            value={size()}
            style={{width: '56px'}}
            onChange={e => setSize(Number(e.currentTarget.value))}
          />
        </label>
        <label>
          Seed{' '}
          <input
            type="number"
            value={seed()}
            style={{width: '56px'}}
            onChange={e => setSeed(Number(e.currentTarget.value))}
          />
        </label>
        <button
          onClick={() => {
            props.hooks.generate(size(), players(), seed());
            follow();
            setMessage(`Generated seed ${seed()}.`);
            setSeed(seed() + 1);
          }}
        >
          Generate
        </button>
        <button
          onClick={() => {
            props.hooks.newMap(size(), players());
            follow();
            setMessage('New blank map.');
          }}
        >
          Blank
        </button>
      </div>
      <label>
        Name{' '}
        <input value={name()} onInput={e => setName(e.currentTarget.value)} />
      </label>
      <button
        onClick={() => {
          setMessage(props.hooks.save(name()));
          setSlots(listMaps());
        }}
      >
        Save
      </button>
      <For each={slots()}>
        {slot => (
          <button
            onClick={() => {
              setMessage(props.hooks.open(slot));
              follow();
            }}
          >
            Open {slot}
          </button>
        )}
      </For>
      <button onClick={() => props.hooks.exportFile()}>Export file</button>
      <label>
        Import{' '}
        <input
          type="file"
          accept=".json"
          onChange={e => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            void props.hooks.importFile(file).then(result => {
              follow();
              setMessage(result);
              // So that the same file can be imported again.
              input.value = '';
            });
          }}
        />
      </label>
      <button onClick={() => setMessage(props.hooks.play())}>Play</button>
      <button onClick={() => props.hooks.leave()}>Menu</button>
      <div role="status">{message()}</div>
    </div>
  );
}

export function mountEditorPanel(
  root: HTMLElement,
  hooks: EditorHooks,
  brush: BrushOptions,
): () => void {
  return render(() => <Panel hooks={hooks} brush={brush} />, root);
}
