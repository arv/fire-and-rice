/** The editor's tools, as a plain panel. */
import {For, createSignal, type JSX} from 'solid-js';
import {render} from 'solid-js/web';
import {MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid';
import {NODE_DEFS, TERRAIN_DEFS} from '../sim/defs/terrain';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {Tool} from './brush';
import type {EditorHooks} from './editorScreen';
import {listMaps} from './storage';

const TOOLS: {name: string; tool: Tool}[] = [
  ...TERRAIN_DEFS.map(d => ({
    name: d.name,
    tool: {kind: 'terrain' as const, terrain: d.id},
  })),
  ...NODE_DEFS.map(d => ({
    name: d.id === 0 ? 'Erase node' : d.name,
    tool: {kind: 'node' as const, node: d.id},
  })),
  {name: 'Raise', tool: {kind: 'height', dir: 1}},
  {name: 'Lower', tool: {kind: 'height', dir: -1}},
  {name: 'Roughen', tool: {kind: 'noise'}},
];

function Panel(props: {hooks: EditorHooks}): JSX.Element {
  const [tool, setTool] = createSignal(
    TOOLS.findIndex(
      t => t.tool.kind === 'terrain' && t.tool.terrain === Terrain.water,
    ),
  );
  const [radius, setRadius] = createSignal(3);
  const [folds, setFolds] = createSignal(1);
  const [size, setSize] = createSignal(96);
  const [players, setPlayers] = createSignal(2);
  const [name, setName] = createSignal('Untitled');
  const [slots, setSlots] = createSignal(listMaps());
  const [message, setMessage] = createSignal('');
  const brush = (): void =>
    props.hooks.setBrush({radius: radius(), folds: folds()});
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
      <div style={{'display': 'flex', 'flex-wrap': 'wrap', 'gap': '4px'}}>
        <For each={TOOLS}>
          {(t, i) => (
            <button
              aria-pressed={tool() === i()}
              disabled={tool() === i()}
              onClick={() => {
                setTool(i());
                props.hooks.setTool(t.tool);
              }}
            >
              {t.name}
            </button>
          )}
        </For>
      </div>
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
          value={folds()}
          onChange={e => {
            setFolds(Number(e.currentTarget.value));
            brush();
          }}
        >
          <For each={[1, 2, 3, 4]}>{n => <option value={n}>{n}</option>}</For>
        </select>
      </label>
      <div style={{display: 'flex', gap: '4px'}}>
        <button onClick={() => props.hooks.undo()}>Undo</button>
        <button onClick={() => props.hooks.redo()}>Redo</button>
      </div>
      <div style={{'display': 'flex', 'gap': '4px', 'flex-wrap': 'wrap'}}>
        <label>
          Side{' '}
          <input
            type="number"
            min={MIN_MAP_SIZE}
            max={MAX_MAP_SIZE}
            step="2"
            value={size()}
            style={{width: '60px'}}
            onChange={e => setSize(Number(e.currentTarget.value))}
          />
        </label>
        <label>
          Players{' '}
          <select
            value={players()}
            onChange={e => setPlayers(Number(e.currentTarget.value))}
          >
            <For each={[1, 2, 3, 4]}>{n => <option value={n}>{n}</option>}</For>
          </select>
        </label>
        <button onClick={() => props.hooks.newMap(size(), players())}>
          New map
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
              setName(slot);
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
            const file = e.currentTarget.files?.[0];
            if (file) void props.hooks.importFile(file).then(setMessage);
          }}
        />
      </label>
      <button onClick={() => setMessage(props.hooks.play())}>Play</button>
      <button onClick={() => props.hooks.leave()}>Menu</button>
      <div>{message()}</div>
    </div>
  );
}

export function mountEditorPanel(
  root: HTMLElement,
  hooks: EditorHooks,
): () => void {
  return render(() => <Panel hooks={hooks} />, root);
}
