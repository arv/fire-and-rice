/** The editor's tools, as a plain panel. */
import {For, createSignal, type JSX} from 'solid-js';
import {render} from 'solid-js/web';
import {MAX_MAP_SIZE, MIN_MAP_SIZE} from '../shared/grid';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen';
import {NODE_DEFS, TERRAIN_DEFS} from '../sim/defs/terrain';
import * as Node from '../sim/ids/nodeIdEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {Info, TipButton} from '../ui/Tooltip';
import {editorToolWords} from '../ui/tooltipText';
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
                <TipButton
                  aria-pressed={tool() === choice.name}
                  tip={editorToolWords(choice.tool)}
                  // Greyed, not disabled: it keeps its tooltip.
                  style={{opacity: tool() === choice.name ? 0.5 : 1}}
                  onClick={() => {
                    setTool(choice.name);
                    props.hooks.setTool(choice.tool);
                  }}
                >
                  {choice.name}
                </TipButton>
              )}
            </For>
          </div>
        )}
      </For>
      <div>
        <Info tip="How far the brush reaches, in tiles.">
          Brush radius {radius()}
        </Info>
        <input
          aria-label="Brush radius"
          type="range"
          min="1"
          max="12"
          value={radius()}
          onInput={e => {
            setRadius(Number(e.currentTarget.value));
            brush();
          }}
        />
      </div>
      <div>
        <Info tip="Repeat each stroke, turned about the middle of the map.">
          Symmetry
        </Info>{' '}
        <select
          aria-label="Symmetry"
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
      </div>
      <div style={row}>
        <TipButton
          tip={{text: 'Take back the last change.', shortcut: 'Ctrl/⌘+Z'}}
          onClick={() => props.hooks.undo()}
        >
          Undo
        </TipButton>
        <TipButton
          tip={{
            text: 'Bring back what was undone.',
            shortcut: 'Ctrl/⌘+Shift+Z',
          }}
          onClick={() => props.hooks.redo()}
        >
          Redo
        </TipButton>
      </div>
      <div style={row}>
        <div>
          <Info tip="Seats on the next generated or blank map.">Players</Info>{' '}
          <select
            aria-label="Players"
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
        </div>
        <div>
          <Info tip="Tiles across the next generated or blank map.">Side</Info>{' '}
          <input
            aria-label="Side"
            type="number"
            min={MIN_MAP_SIZE}
            max={MAX_MAP_SIZE}
            step="2"
            value={size()}
            style={{width: '56px'}}
            onChange={e => setSize(Number(e.currentTarget.value))}
          />
        </div>
        <div>
          <Info tip="The number the next map is generated from. Goes up after each.">
            Seed
          </Info>{' '}
          <input
            aria-label="Seed"
            type="number"
            value={seed()}
            style={{width: '56px'}}
            onChange={e => setSeed(Number(e.currentTarget.value))}
          />
        </div>
        <TipButton
          tip="Replace this map with a generated one. No undo."
          onClick={() => {
            props.hooks.generate(size(), players(), seed());
            follow();
            setMessage(`Generated seed ${seed()}.`);
            setSeed(seed() + 1);
          }}
        >
          Generate
        </TipButton>
        <TipButton
          tip="Replace this map with an empty one. No undo."
          onClick={() => {
            props.hooks.newMap(size(), players());
            follow();
            setMessage('New blank map.');
          }}
        >
          Blank
        </TipButton>
      </div>
      <div>
        <Info tip="The name the map is saved under.">Name</Info>{' '}
        <input
          aria-label="Name"
          value={name()}
          onInput={e => setName(e.currentTarget.value)}
        />
      </div>
      <TipButton
        tip="Keep the map under its name, in this browser."
        onClick={() => {
          setMessage(props.hooks.save(name()));
          setSlots(listMaps());
        }}
      >
        Save
      </TipButton>
      <For each={slots()}>
        {slot => (
          <TipButton
            tip="Open this saved map in place of the one shown."
            onClick={() => {
              setMessage(props.hooks.open(slot));
              follow();
            }}
          >
            Open {slot}
          </TipButton>
        )}
      </For>
      <TipButton
        tip="Download the map as a file."
        onClick={() => props.hooks.exportFile()}
      >
        Export file
      </TipButton>
      <div>
        <Info tip="Open a map from a file.">Import</Info>{' '}
        <input
          aria-label="Import"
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
      </div>
      <TipButton
        tip="Play on this map: you at the first start, computer seats at the others."
        onClick={() => setMessage(props.hooks.play())}
      >
        Play
      </TipButton>
      <TipButton
        tip="Back to the start screen."
        onClick={() => props.hooks.leave()}
      >
        Menu
      </TipButton>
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
