/**
 * The start screen, beside a picture of a village: the way to the campaign,
 * a game alone, a game with other people, the replays and the map editor.
 * The first four are screens of their own, named by the address's fragment
 * (#campaign) and reached by plain links, so the browser does the going and
 * the coming back.
 *
 * The lobby is a face of this screen, so walking into a room, backing out and
 * starting the match all happen without a navigation. The address follows
 * along (?mp=CODE): it is the invite link, and what a reload comes back on.
 */
import {
  For,
  Match,
  Show,
  Switch,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js';
import {render} from 'solid-js/web';
import {BUILD_LABEL} from '../app/buildInfo';
import {HEAD_BYTES} from '../app/fileStore';
import {missionUrl} from '../app/gameConfig';
import {dropNote, importDropped} from '../app/importDrop';
import {readReplayVersion} from '../app/replay';
import {deleteReplayFile, listReplayFiles} from '../app/replayStore';
import {backClick, cameFrom, goto, onAddressChange} from '../app/router';
import {deleteSaveFile, listSaveFiles} from '../app/saveStore';
import {setUpdateStage} from '../app/serviceWorker';
import {onFilesChanged} from '../net/fileIndex';
import type {LobbyRequest, LobbyResult} from '../net/lobbyClient';
import {defaultLobbyConfig} from '../protocol/lobby';
import {REPLAY_VERSION} from '../shared/replayVersion';
import {
  DIFFICULTY_DEFS,
  difficultyDef,
  parseDifficultyId,
} from '../sim/defs/difficulty';
import {
  CAMPAIGN_DEFS,
  campaignMissions,
  missionDef,
  parseMissionId,
  type CampaignDef,
} from '../sim/defs/missions';
import * as DifficultyId from '../sim/ids/difficultyEnum.ts';
import {accountControl} from './Account';
import {campaignRows, completedMissions} from './campaign';
import {FullscreenButton} from './FullscreenButton';
import {Glyph} from './icons';
import {Lobby} from './Lobby';
import {OpenGames} from './OpenGames';
import {SETTINGS_DIALOG, SettingsDialog} from './SettingsDialog.tsx';
import {replayLabel, saveLabel, type ShelfLabel} from './shelfView';
import './theme.css';
import './menu.css';
import './print-tokens.css';
import './print-menu.css';
import {frameReading} from './store';
import {ProvinceMap} from './story/StoryArt';
import {Info, TipButton} from './Tooltip';
import {LOCKED_MISSION_WORDS} from './tooltipText';
import {fpsShown, viewSettings} from './viewSettings.ts';

interface Row {
  name: string;
  /** What to say beside the name. */
  note: string;
  /** This build can open it. */
  readable: boolean;
  /** A saved game of a campaign mission. */
  mission?: boolean;
  /** The tooltip on the open button. */
  tip: string;
  /** A blob URL for the file, minted with the row for the drag out. */
  url: string;
  /** The file itself, for export: kept and exportable whatever its state. */
  file: File;
}

/** A shelf that cannot be listed is an empty shelf, not a broken menu. */
function settle(rows: () => Promise<Row[]>): () => Promise<Row[]> {
  return () => rows().catch(() => []);
}

/** True while one of the shelves' own rows is in flight: the menu must not
 * catch its own outbound drag and file a duplicate of it. */
let dragOut = false;

function exportFile(row: Row): void {
  const url = URL.createObjectURL(row.file);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${row.name}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function saveRows(): Promise<Row[]> {
  return (await listSaveFiles()).map(file => {
    const label = saveLabel(file.world);
    const seats = file.meta?.opponents;
    const mission = parseMissionId(file.meta?.mission);
    return {
      name: file.name,
      readable: label.readable,
      mission: mission !== undefined,
      tip: label.tip,
      file: file.file,
      url: '',
      note: !label.readable
        ? label.note
        : mission !== undefined
          ? missionDef(mission)!.name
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
      const label: ShelfLabel = replayLabel(
        readReplayVersion(head),
        REPLAY_VERSION,
      );
      return {
        name: file.name,
        readable: label.readable,
        tip: label.tip,
        file: file.file,
        url: '',
        note: label.note,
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
            {row => {
              // Minted with the row and revoked with it: dragend is too soon
              // to revoke, a desktop drop may still be reading from it.
              row.url = URL.createObjectURL(row.file);
              onCleanup(() => URL.revokeObjectURL(row.url));
              return (
                <li
                  draggable={true}
                  onDragStart={e => {
                    dragOut = true;
                    const dt = e.dataTransfer;
                    if (!dt) return;
                    // Two spellings of "this file": the item for a web drop
                    // target, DownloadURL for Chromium's drop onto a desktop.
                    // Both are in hand now — a drag cannot wait on OPFS.
                    dt.items.add(row.file);
                    dt.setData(
                      'DownloadURL',
                      `application/json:${row.name}.json:${row.url}`,
                    );
                    dt.effectAllowed = 'copy';
                  }}
                  onDragEnd={() => {
                    dragOut = false;
                  }}
                >
                  <TipButton
                    class="open"
                    tip={row.tip}
                    inactive={!row.readable}
                    onClick={() => props.open(row.name)}
                  >
                    <span>{row.name}</span>
                    <small>{row.note}</small>
                  </TipButton>
                  <TipButton
                    aria-label={`Export ${row.name}`}
                    tip="Save a copy of the file to your computer."
                    onClick={() => exportFile(row)}
                  >
                    <Glyph name="export" />
                  </TipButton>
                  <TipButton
                    aria-label={`Delete ${row.name}`}
                    tip="Delete it for good. You are asked first."
                    onClick={() => {
                      if (confirm(`Delete "${row.name}" for good?`)) {
                        props.remove(row.name);
                      }
                    }}
                  >
                    <Glyph name="demolish" />
                  </TipButton>
                </li>
              );
            }}
          </For>
        </ul>
      </section>
    </Show>
  );
}

/** One campaign: its missions in order, each open once the one before it
 * is won. The story has the map of its province above them. */
function Campaign(props: {
  campaign: CampaignDef;
  open(url: string): void;
}): JSX.Element {
  // Again when progress arrives from the account.
  const rows = createMemo(() =>
    campaignRows(campaignMissions(props.campaign.key), completedMissions()),
  );
  const titleId = `campaign-${props.campaign.key}`;
  return (
    <Show when={rows().length > 0}>
      <section class="campaign" aria-labelledby={titleId}>
        <h2 id={titleId}>{props.campaign.name}</h2>
        <p>{props.campaign.about}</p>
        <Show when={props.campaign.key === 'crow'}>
          <ProvinceMap stops={rows()} />
        </Show>
        <ol>
          <For each={rows()}>
            {row => (
              <li>
                <TipButton
                  class="open"
                  tip={{
                    title: row.name,
                    text: row.tagline,
                    note: row.open ? null : LOCKED_MISSION_WORDS,
                  }}
                  inactive={!row.open}
                  onClick={() => props.open(missionUrl(row.id))}
                >
                  <span>
                    {row.chapter}. {row.name}
                  </span>
                  <small>
                    <Show when={row.done || !row.open}>
                      <Glyph name={row.done ? 'check' : 'lock'} />{' '}
                      {row.done ? 'Won' : 'Locked'}
                    </Show>
                  </small>
                </TipButton>
              </li>
            )}
          </For>
        </ol>
      </section>
    </Show>
  );
}

/** The number a new map is made from: every game gets new ground. */
function randomSeed(): number {
  return 1 + Math.floor(Math.random() * 999_999);
}

/** A room of one's own. */
function newRoom(open: boolean): LobbyRequest {
  return {
    mp: 'new',
    open,
    init: {...defaultLobbyConfig(), seed: randomSeed()},
  };
}

/** The start screen's other screens, by their fragment. */
const PLACES = [
  {id: 'campaign', name: 'Campaign', about: 'A story, and the lessons.'},
  {
    id: 'single-player',
    name: 'Single player',
    about: 'A new map, alone or against the computer.',
  },
  {id: 'multiplayer', name: 'Multiplayer', about: 'Play with other people.'},
  {id: 'replays', name: 'Replays', about: 'Watch a finished game again.'},
] as const;

type Place = (typeof PLACES)[number];

/** The screen the address names; none is the first one. */
function placeFromUrl(): Place | undefined {
  return PLACES.find(place => `#${place.id}` === location.hash);
}

/** The room the address names: an invite link, or a reload. */
function roomFromUrl(): LobbyRequest | null {
  const params = new URLSearchParams(location.search);
  const mp = params.get('mp');
  if (mp === null || mp === '') return null;
  const request = newRoom(params.get('open') !== '0');
  return mp === 'new' ? request : {...request, mp};
}

/** The address with this room in it, or with none, keeping ?relay=: a
 * reload without it would look for the room on a different server. */
function roomUrl(code: string | null): string {
  const params = new URLSearchParams(location.search);
  params.delete('open');
  if (code === null) params.delete('mp');
  else params.set('mp', code);
  const query = params.toString();
  // Out of a room is back where the rooms are, from an invite link too.
  return `${location.pathname}${query && `?${query}`}#multiplayer`;
}

function setRoomInUrl(code: string | null): void {
  history.replaceState(null, '', roomUrl(code));
}

/** A new game's settings, kept while the player looks at other screens. */
const [ai, setAi] = createSignal('1');
const [strength, setStrength] = createSignal('normal');

function NewGame(props: {open(url: string): void}): JSX.Element {
  return (
    <form
      class="new-game"
      onSubmit={e => {
        e.preventDefault();
        const level = ai() !== '0' ? `&difficulty=${strength()}` : '';
        props.open(`?seed=${randomSeed()}&ai=${ai()}${level}`);
      }}
    >
      <div class="field">
        <Info tip="How many computer players share the map.">
          Computer players
        </Info>
        <select
          aria-label="Computer players"
          value={ai()}
          onChange={e => setAi(e.currentTarget.value)}
        >
          <For each={['0', '1', '2', '3']}>
            {n => <option value={n}>{n}</option>}
          </For>
        </select>
      </div>
      <div class="field">
        <Info tip="How well the computer players play.">Computer strength</Info>
        <select
          aria-label="Computer strength"
          value={strength()}
          onChange={e => setStrength(e.currentTarget.value)}
        >
          <For each={DIFFICULTY_DEFS}>
            {def => <option value={def.key}>{def.name}</option>}
          </For>
        </select>
      </div>
      <small class="blurb">
        {
          difficultyDef(parseDifficultyId(strength()) ?? DifficultyId.normal)
            .summary
        }
      </small>
      <TipButton
        class="primary"
        type="submit"
        tip="Start a game with these settings."
      >
        New game
      </TipButton>
    </form>
  );
}

function Menu(props: {onRoom(request: LobbyRequest): void}): JSX.Element {
  const account = accountControl();
  const [place, setPlace] = createSignal(placeFromUrl());
  onCleanup(onAddressChange(() => setPlace(placeFromUrl())));
  const [saves, savesActions] = createResource(settle(saveRows));
  // A sync can bring saves down from the account, or delete one deleted on
  // another device: the shelf shows what is here now, read once a run of
  // changes pauses rather than once for each file.
  let refetchTimer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(
    onFilesChanged(() => {
      clearTimeout(refetchTimer);
      refetchTimer = setTimeout(() => void savesActions.refetch(), 150);
    }),
  );
  onCleanup(() => clearTimeout(refetchTimer));
  const [replays, replaysActions] = createResource(settle(replayRows));
  const open = (url: string): void => goto(url);
  const [note, setNote] = createSignal('');
  const [over, setOver] = createSignal(0);
  const fileDrag = (e: DragEvent): boolean =>
    !dragOut && (e.dataTransfer?.types.includes('Files') ?? false);
  // A file dropped anywhere else must not become a navigation (the
  // browser would replace the game with a page of JSON). Only drags
  // carrying files: a text drag into a box needs its default.
  const swallow = (e: DragEvent): void => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  };
  onMount(() => {
    window.addEventListener('dragover', swallow);
    window.addEventListener('drop', swallow);
  });
  onCleanup(() => {
    window.removeEventListener('dragover', swallow);
    window.removeEventListener('drop', swallow);
  });
  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    setOver(0);
    const dropped = Array.from(e.dataTransfer?.files ?? []);
    if (dragOut || dropped.length === 0) return;
    void importDropped(dropped).then(result => {
      setNote(dropNote(result, dropped.length));
      void savesActions.refetch();
      void replaysActions.refetch();
    });
  };
  /** The shelf of the campaign's saved games, or of all the others. */
  const savedGames = (mission: boolean): JSX.Element => (
    <Shelf
      title="Saved games"
      rows={saves()?.filter(row => row.mission === mission)}
      open={name => open(`?load=${encodeURIComponent(name)}`)}
      remove={name =>
        void deleteSaveFile(name).then(() => savesActions.refetch())
      }
    />
  );
  return (
    <main
      class="menu start"
      data-look={viewSettings().look}
      classList={{dropping: over() > 0}}
      onDragEnter={e => {
        if (!fileDrag(e)) return;
        e.preventDefault();
        setOver(d => d + 1);
      }}
      onDragLeave={() => setOver(d => Math.max(0, d - 1))}
      onDragOver={e => {
        if (!fileDrag(e) || !e.dataTransfer) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={onDrop}
    >
      <div class="page">
        <Show
          when={place()}
          fallback={
            <>
              <header>
                {/* The name in Japanese on a war banner: ornament only, and
                  hidden from screen readers. */}
                <span class="nobori" lang="ja" aria-hidden="true">
                  火米
                </span>
                <h1>Fire and Rice</h1>
                <p>Feed the village. Arm the clan.</p>
              </header>
              <nav>
                <For each={PLACES.filter(to => to.id !== 'replays')}>
                  {to => (
                    <a class="place" href={`#${to.id}`}>
                      {to.name}
                      <small>{to.about}</small>
                    </a>
                  )}
                </For>
              </nav>
              <div class="tools">
                <TipButton
                  tip="Make and change maps."
                  onClick={() => open('?editor')}
                >
                  Map editor
                </TipButton>
                <TipButton
                  tip="Watch a finished game again."
                  onClick={() => (location.hash = 'replays')}
                >
                  Replays
                </TipButton>
                <TipButton
                  tip="Every building, unit and good, and how the game works."
                  onClick={() => open('/docs')}
                >
                  Guide
                </TipButton>
              </div>
            </>
          }
        >
          {at => (
            <header>
              <h1>{at().name}</h1>
              <p>
                <a href="#" onClick={backClick}>
                  <Glyph name="back" /> Back
                </a>
              </p>
            </header>
          )}
        </Show>
        <Switch>
          <Match when={place()?.id === 'campaign'}>
            <For each={CAMPAIGN_DEFS}>
              {campaign => <Campaign campaign={campaign} open={open} />}
            </For>
            {savedGames(true)}
          </Match>
          <Match when={place()?.id === 'single-player'}>
            <NewGame open={open} />
            {savedGames(false)}
          </Match>
          <Match when={place()?.id === 'multiplayer'}>
            <OpenGames
              onHost={() => props.onRoom(newRoom(true))}
              onJoin={mp => props.onRoom({...newRoom(true), mp})}
            />
          </Match>
          <Match when={place()?.id === 'replays'}>
            <Show when={replays()?.length === 0}>
              <p class="none">No replays yet.</p>
            </Show>
            <Shelf
              title="Saved replays"
              rows={replays()}
              open={name => open(`?replay=${encodeURIComponent(name)}`)}
              remove={name =>
                void deleteReplayFile(name).then(() => replaysActions.refetch())
              }
            />
          </Match>
        </Switch>
        <p class="drop-note" role="status">
          {note() ||
            (place() && place()!.id !== 'multiplayer'
              ? 'Drop a saved game or a replay file here to keep it.'
              : '')}
        </p>
        <small class="build">
          <span>{BUILD_LABEL}</span>
          {/* The village behind the menu, as the match's top bar counts its
            frames: kept from the start, shown once there is a reading. */}
          <Show when={fpsShown()}>
            <span class="fps" classList={{waiting: !frameReading()}}>
              <span class="figure">{frameReading()?.fps ?? 0}</span> fps
            </span>
          </Show>
        </small>
        {/* What the account button opens: over the page, in its look. */}
        <account.Panels />
      </div>
      {/* The page's corner: the settings, the account and full screen, out
          of the flow, on every page of the menu. The settings are a choice
          about the game, not a place in it, so they sit here as the match's
          do in its bar (TopBar.tsx). */}
      <div class="corner">
        <TipButton
          class="settings"
          aria-label="Settings"
          tip="Settings: the frame counter, the interface's look, the mouse and the sound."
          attr:commandfor={SETTINGS_DIALOG}
          attr:command="show-modal"
        >
          <Glyph name="settings" />
        </TipButton>
        <account.Button />
        <FullscreenButton />
      </div>
      {/* The match's own settings (SettingsDialog.tsx): a choice made here
          holds there, and the look takes the menu at once. */}
      <SettingsDialog />
    </main>
  );
}

export interface MenuHost {
  /** A match with others has started: take the page from the menu. */
  onBegin(lobby: LobbyResult): void;
}

function MenuApp(props: {host: MenuHost}): JSX.Element {
  const [room, setRoom] = createSignal(roomFromUrl());
  /** Whether the history entry under the lobby is ours to go back to. */
  let pushed = false;

  const enter = (request: LobbyRequest): void => {
    // The same address for now: the code is written in once there is one.
    history.pushState(null, '', location.href);
    pushed = true;
    setRoom(request);
    if (request.mp !== 'new') setRoomInUrl(request.mp);
  };
  const leave = (): void => {
    // Going back, not rewriting, so that Back from the start screen still
    // leaves the way it did before the room was entered.
    if (pushed || cameFrom(roomUrl(null))) {
      pushed = false;
      history.back();
    } else setRoomInUrl(null);
    setRoom(null);
  };

  // The back gesture in a room means what the Leave button does. The browser
  // has already moved, so only the screen is left to change; taking the
  // lobby down closes its socket.
  const onPop = (): void => {
    pushed = false;
    setRoom(roomFromUrl());
  };
  window.addEventListener('popstate', onPop);
  onCleanup(() => window.removeEventListener('popstate', onPop));

  // A room has other people in it, and a reload would walk out on them: no
  // new version takes the page there. The match it starts may take one
  // while it loads, as the seat it was given is stashed for a reload.
  createEffect<boolean>(was => {
    const inRoom = room() !== null;
    if (inRoom !== was) setUpdateStage(inRoom ? 'held' : 'menu');
    return inRoom;
  }, false);

  return (
    <Show when={room()} keyed fallback={<Menu onRoom={enter} />}>
      {request => (
        <Lobby
          request={request}
          onCode={setRoomInUrl}
          onBegin={result => props.host.onBegin(result)}
          onLeave={leave}
          onRetry={() => setRoom({...request})}
        />
      )}
    </Show>
  );
}

let dispose: (() => void) | null = null;

export function mountMenu(host: MenuHost): void {
  const root = document.getElementById('menu')!;
  root.style.display = 'block';
  dispose = render(() => <MenuApp host={host} />, root);
}

export function unmountMenu(): void {
  dispose?.();
  dispose = null;
  document.getElementById('menu')!.style.display = 'none';
}
