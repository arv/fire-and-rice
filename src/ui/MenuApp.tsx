/**
 * A plain start screen: a new game, a game with other people, the saved
 * games, replays and the map editor. The real one is a later task.
 *
 * The lobby is a face of this screen, so walking into a room, backing out and
 * starting the match all happen without a navigation. The address follows
 * along (?mp=CODE): it is the invite link, and what a reload comes back on.
 */
import {
  For,
  Show,
  createResource,
  createSignal,
  onCleanup,
  type JSX,
} from 'solid-js';
import {render} from 'solid-js/web';
import {HEAD_BYTES} from '../app/fileStore';
import {missionUrl} from '../app/gameConfig';
import {readReplayVersion} from '../app/replay';
import {deleteReplayFile, listReplayFiles} from '../app/replayStore';
import {goto} from '../app/router';
import {deleteSaveFile, listSaveFiles} from '../app/saveStore';
import type {LobbyRequest, LobbyResult} from '../net/lobbyClient';
import {DEFAULT_SEED, defaultLobbyConfig} from '../protocol/lobby';
import {REPLAY_VERSION} from '../shared/replayVersion';
import {canReadSave} from '../shared/saveVersion';
import {
  DIFFICULTY_DEFS,
  difficultyDef,
  parseDifficultyId,
} from '../sim/defs/difficulty';
import {MISSION_DEFS, missionDef, parseMissionId} from '../sim/defs/missions';
import * as DifficultyId from '../sim/ids/difficultyEnum.ts';
import {campaignRows, completedMissions} from './campaign';
import {FullscreenButton} from './FullscreenButton';
import {Glyph} from './icons';
import {Lobby} from './Lobby';
import './menu.css';
import {OpenGames} from './OpenGames';
import {Info, TipButton} from './Tooltip';
import {LOCKED_MISSION_WORDS, VICTORY_WORDS} from './tooltipText';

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
    const mission = parseMissionId(file.meta?.mission);
    return {
      name: file.name,
      readable,
      note: !readable
        ? 'From another version'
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
                <TipButton
                  class="open"
                  tip={
                    row.readable
                      ? 'Open it.'
                      : 'This version of the game cannot open it.'
                  }
                  inactive={!row.readable}
                  onClick={() => props.open(row.name)}
                >
                  <span>{row.name}</span>
                  <small>{row.note}</small>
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
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

/** The missions in order, each open once the one before it is won. */
function Campaign(props: {open(url: string): void}): JSX.Element {
  const rows = campaignRows(MISSION_DEFS, completedMissions());
  return (
    <Show when={rows.length > 0}>
      <section class="campaign">
        <h2>Campaign</h2>
        <ol>
          <For each={rows}>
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
                    {row.id + 1}. {row.name}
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

/** A room of one's own. Each gets a new map: the one fixed seed would make
 * every match with others the same ground. */
function newRoom(open: boolean): LobbyRequest {
  const seed = 1 + Math.floor(Math.random() * 999_999);
  return {mp: 'new', open, init: {...defaultLobbyConfig(), seed}};
}

/** The room the address names: an invite link, or a reload. */
function roomFromUrl(): LobbyRequest | null {
  const params = new URLSearchParams(location.search);
  const mp = params.get('mp');
  if (mp === null || mp === '') return null;
  const request = newRoom(params.get('open') !== '0');
  return mp === 'new' ? request : {...request, mp};
}

/** Write the room into the address, or take it out, keeping ?relay=: a
 * reload without it would look for the room on a different server. */
function setRoomInUrl(code: string | null): void {
  const params = new URLSearchParams(location.search);
  params.delete('open');
  if (code === null) params.delete('mp');
  else params.set('mp', code);
  const query = params.toString();
  history.replaceState(null, '', query ? `?${query}` : location.pathname);
}

function Menu(props: {onRoom(request: LobbyRequest): void}): JSX.Element {
  const [seed, setSeed] = createSignal(String(DEFAULT_SEED));
  const [ai, setAi] = createSignal('0');
  const [strength, setStrength] = createSignal('normal');
  const [victory, setVictory] = createSignal('');
  const [saves, savesActions] = createResource(saveRows);
  const [replays, replaysActions] = createResource(replayRows);
  const open = (url: string): void => goto(url, {force: true});
  return (
    <main class="menu">
      <h1>Sengoku (working title)</h1>
      <form
        onSubmit={e => {
          e.preventDefault();
          const how = victory() ? `&victory=${victory()}` : '';
          const level = ai() !== '0' ? `&difficulty=${strength()}` : '';
          open(`?seed=${encodeURIComponent(seed())}&ai=${ai()}${level}${how}`);
        }}
      >
        <div class="field">
          <Info tip="The number the map is made from.">Seed</Info>
          <input
            aria-label="Seed"
            value={seed()}
            size={8}
            inputmode="numeric"
            onInput={e => setSeed(e.currentTarget.value)}
          />
        </div>
        <div class="field">
          <Info tip="How many computer players share the map.">
            Computer seats
          </Info>
          <select
            aria-label="Computer seats"
            value={ai()}
            onChange={e => setAi(e.currentTarget.value)}
          >
            <For each={['0', '1', '2', '3']}>
              {n => <option value={n}>{n}</option>}
            </For>
          </select>
        </div>
        <div class="field">
          <Info tip="How well the computer players play.">
            Computer strength
          </Info>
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
        <div class="field">
          <Info tip={VICTORY_WORDS}>Victory</Info>
          <select
            aria-label="Victory"
            value={victory()}
            onChange={e => setVictory(e.currentTarget.value)}
          >
            <option value="">Conquest and prestige</option>
            <option value="conquest">Conquest only</option>
          </select>
        </div>
        <small class="blurb">
          {
            difficultyDef(parseDifficultyId(strength()) ?? DifficultyId.normal)
              .summary
          }
        </small>
        <TipButton type="submit" tip="Start a game with these settings.">
          New game
        </TipButton>
        <TipButton tip="Make and change maps." onClick={() => open('?editor')}>
          Map editor
        </TipButton>
        <FullscreenButton />
      </form>
      <Campaign open={open} />
      <OpenGames
        onHost={() => props.onRoom(newRoom(true))}
        onJoin={mp => props.onRoom({...newRoom(true), mp})}
      />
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
    history.pushState(null, '', location.pathname + location.search);
    pushed = true;
    setRoom(request);
    if (request.mp !== 'new') setRoomInUrl(request.mp);
  };
  const leave = (): void => {
    setRoom(null);
    // Going back, not rewriting, so that Back from the start screen still
    // leaves the way it did before the room was entered.
    if (pushed) {
      pushed = false;
      history.back();
    } else setRoomInUrl(null);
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
