/**
 * The room before a match: the code to invite with, the four seats, the
 * settings every seat watches the host change, the table talk and Start.
 *
 * Much of what shows here was written by the server or by whoever else is at
 * the table: the code, the seats, the settings, the chat. It all goes in as
 * JSX text, never as markup. Keep it that way: this origin holds the saves
 * and the seat token.
 */
import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js';
import {
  runLobby,
  type LobbyHooks,
  type LobbyRequest,
  type LobbyResult,
} from '../net/lobbyClient';
import {MAX_CHAT_CHARS, sanitizeChatText} from '../protocol/chat';
import {MAX_SEATS, type LobbySeat} from '../protocol/lobby';
import {relayUrl} from '../protocol/relayUrl';
import {
  DIFFICULTY_DEFS,
  difficultyDef,
  parseDifficultyId,
} from '../sim/defs/difficulty';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen';
import {DEADLINE_CHOICES} from '../sim/defs/prestige';
import {HOME_LAYOUTS} from '../sim/defs/variety';
import * as DifficultyId from '../sim/ids/difficultyEnum.ts';
import {Crest, seatCss} from './Crest';
import {ReplayNotice, SharingLine} from './ReplayNotice.tsx';
import {Stack} from './Stack';
import {Info, TipButton} from './Tooltip';
import {VarietyFields} from './VarietyFields';
import {omenChoice, omensOfChoice} from './varietyView';

/** The sizes a host may name: the ones the seats would pick between. */
const MAP_SIZES = [...new Set(Object.values(MAP_SIZE_BY_SEATS))];

/** What a seat is called at this table: its player's display name, or
 * "Guest" for one who is not signed in. */
function seatName(
  seats: readonly LobbySeat[],
  seat: number,
  yourSeat: number,
): string {
  if (seat === yourSeat) return 'You';
  return seats[seat]?.name ?? 'Guest';
}

function Room(props: {hooks: LobbyHooks; onLeave: () => void}): JSX.Element {
  const view = (): ReturnType<LobbyHooks['view']> => props.hooks.view();
  // Read off the seat, not remembered: if the host leaves, the server
  // renumbers the seats, and whoever lands in the first runs the room.
  const isHost = (): boolean => view().yourSeat === 0;
  const free = (): number => MAX_SEATS - view().seats.length;
  /** Computer seats the match will really have: the host's number is kept
   * when people take the chairs, in case they leave again. */
  const computers = (): number =>
    Math.max(0, Math.min(view().config.ai, free()));
  const seats = createMemo(() => {
    const out: {name: string; filled: boolean}[] = view().seats.map((_, i) => {
      const name = seatName(view().seats, i, view().yourSeat);
      return {name: i === 0 ? `${name} (host)` : name, filled: true};
    });
    for (let i = 0; i < computers(); i++) {
      out.push({name: 'Computer', filled: true});
    }
    while (out.length < MAX_SEATS) out.push({name: 'Open', filled: false});
    return out;
  });
  const sizeBySeats = (): number =>
    MAP_SIZE_BY_SEATS[view().seats.length + computers()]!;
  /** Why a setting will not move, for a guest's tooltips. */
  const hostOnly = (): string | null =>
    isHost() ? null : 'Only the host can change this';

  const [copied, setCopied] = createSignal(false);
  const share = (): void => {
    void props.hooks.onShare().then(
      how => {
        if (how !== 'copied') return; // a share sheet is its own answer
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => undefined,
    );
  };

  let log: HTMLDivElement | undefined;
  // Keep the newest line in view, through a memo of its id, so a settings
  // echo does not drag someone who scrolled up back down.
  const newest = createMemo(() => view().chat.at(-1)?.id ?? 0);
  createEffect(() => {
    if (newest() > 0 && log) log.scrollTop = log.scrollHeight;
  });

  return (
    <>
      <section class="invite">
        <span>
          Room <strong class="code">{view().code}</strong>
        </span>
        <TipButton
          tip="Pass on a link that brings others to this room."
          onClick={share}
        >
          <Stack
            words={['Copy invite link', 'Link copied']}
            shown={copied() ? 'Link copied' : 'Copy invite link'}
          />
        </TipButton>
        <div class="field">
          <input
            type="checkbox"
            aria-label="Show in the list of open games"
            checked={view().open}
            disabled={!isHost()}
            onChange={e => props.hooks.onListed(e.currentTarget.checked)}
          />
          {/* Ticks the box too, as the words beside one should. */}
          <Info
            inactive={!isHost()}
            tip={{
              text: 'Let anyone find this room on the start screen.',
              note: hostOnly(),
            }}
            onClick={() => props.hooks.onListed(!view().open)}
          >
            Show in the list of open games
          </Info>
        </div>
      </section>

      <section>
        <h2>Seats</h2>
        <ol class="seats">
          <For each={seats()}>
            {(seat, i) => (
              <li classList={{empty: !seat.filled}}>
                <Crest seat={i()} />
                {seat.name}
              </li>
            )}
          </For>
        </ol>
      </section>

      {/* Each field is disabled for a guest, not the set: that would take
          the tooltips on their names with it. */}
      <fieldset class="settings">
        <div class="field">
          <Info
            tip={{
              text: 'How many computer players share the map.',
              note: hostOnly(),
            }}
          >
            Computer players
          </Info>
          <select
            aria-label="Computer players"
            disabled={!isHost()}
            value={String(computers())}
            onChange={e =>
              props.hooks.onConfig({ai: Number(e.currentTarget.value)})
            }
          >
            <For each={Array.from({length: free() + 1}, (_, n) => n)}>
              {n => (
                <option value={String(n)} selected={n === computers()}>
                  {n}
                </option>
              )}
            </For>
          </select>
        </div>
        <div class="field">
          <Info
            tip={{
              text: 'The strength of the computer players.',
              note: hostOnly(),
            }}
          >
            Computer strength
          </Info>
          <select
            aria-label="Computer strength"
            disabled={!isHost()}
            onChange={e =>
              props.hooks.onConfig({difficulty: e.currentTarget.value})
            }
          >
            <For each={DIFFICULTY_DEFS}>
              {def => (
                <option
                  value={def.key}
                  selected={
                    def.id ===
                    (parseDifficultyId(view().config.difficulty) ??
                      DifficultyId.normal)
                  }
                >
                  {def.name}
                </option>
              )}
            </For>
          </select>
        </div>
        <small class="blurb">
          {
            difficultyDef(
              parseDifficultyId(view().config.difficulty) ??
                DifficultyId.normal,
            ).summary
          }
        </small>
        <div class="field">
          <Info
            tip={{text: 'How many tiles across the map is.', note: hostOnly()}}
          >
            Map size
          </Info>
          <select
            aria-label="Map size"
            disabled={!isHost()}
            onChange={e => {
              const size = Number(e.currentTarget.value);
              props.hooks.onConfig({size: size > 0 ? size : null});
            }}
          >
            <option value="0" selected={view().config.size === undefined}>
              By seats ({sizeBySeats()} tiles)
            </option>
            <For each={MAP_SIZES}>
              {size => (
                <option value={size} selected={view().config.size === size}>
                  {size} tiles
                </option>
              )}
            </For>
          </select>
        </div>
        <div class="field">
          <Info
            tip={{
              text: 'When time runs out, the most prestige wins; on a tie, the stronger army.',
              note: hostOnly(),
            }}
          >
            Time limit
          </Info>
          <select
            aria-label="Time limit"
            disabled={!isHost()}
            onChange={e => {
              const limit = Number(e.currentTarget.value);
              props.hooks.onConfig({deadline: limit > 0 ? limit : null});
            }}
          >
            <option value="0" selected={view().config.deadline === undefined}>
              None
            </option>
            <For each={DEADLINE_CHOICES}>
              {n => (
                <option value={n} selected={view().config.deadline === n}>
                  {n} minutes
                </option>
              )}
            </For>
          </select>
        </div>
        <VarietyFields
          home={view().config.home ?? HOME_LAYOUTS[0]!.key}
          omen={omenChoice(view().config.omens)}
          onHome={key =>
            props.hooks.onConfig({
              home: key === HOME_LAYOUTS[0]!.key ? null : key,
            })
          }
          onOmen={choice =>
            props.hooks.onConfig({omens: omensOfChoice(choice) ?? null})
          }
          disabled={!isHost()}
          note={hostOnly()}
        />
        {/* Its line is kept, so that the talk below stays put as the
            seats change. */}
        <small
          classList={{absent: computers() === 0}}
          aria-hidden={computers() === 0 ? 'true' : undefined}
        >
          Computer players do nothing yet.
        </small>
      </fieldset>

      <section>
        <h2>
          <Info tip="Everybody in the room reads what is said here.">
            Table talk
          </Info>
        </h2>
        <div class="chat-log" ref={log} aria-live="polite">
          <For each={view().chat}>
            {line => (
              <div>
                <b style={{color: seatCss(line.seat)}}>
                  {line.mine ? 'You' : (line.name ?? 'Guest')}:
                </b>{' '}
                {line.text}
              </div>
            )}
          </For>
        </div>
        <input
          class="chat-line"
          placeholder="Say something and press Enter"
          maxLength={MAX_CHAT_CHARS}
          aria-label="Chat"
          onKeyDown={e => {
            // Enter that commits an IME composition is not a send.
            if (e.key !== 'Enter' || e.isComposing) return;
            const text = sanitizeChatText(e.currentTarget.value);
            e.currentTarget.value = '';
            if (text !== null) props.hooks.onChat(text);
          }}
        />
      </section>

      <div class="actions">
        <Show
          when={isHost()}
          fallback={<span>Waiting for the host to start the match.</span>}
        >
          <TipButton
            class="primary"
            tip="Start the match for everybody in the room."
            onClick={() => props.hooks.onStart()}
          >
            Start match
          </TipButton>
        </Show>
        <TipButton tip="Leave the room." onClick={() => props.onLeave()}>
          Leave
        </TipButton>
      </div>
    </>
  );
}

/** One visit to a room: from opening the socket to the match starting, the
 * player leaving, or the server saying no. */
export function Lobby(props: {
  request: LobbyRequest;
  /** The room has a code: put it in the address, so a reload comes back. */
  onCode: (code: string) => void;
  onBegin: (result: LobbyResult) => void;
  onLeave: () => void;
  /** Knock again, on a new socket. */
  onRetry: () => void;
}): JSX.Element {
  // Null until the lobby has something to show. A stashed seat never does,
  // so a reload mid-match does not flash the lobby.
  const [hooks, setHooks] = createSignal<LobbyHooks | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const seated = (): LobbyHooks | null => {
    const h = hooks();
    return h?.view().seated ? h : null;
  };

  createEffect(() => {
    const code = seated()?.view().code;
    if (code) props.onCode(code);
  });

  const abort = new AbortController();
  // However the lobby goes (Leave, Back, the match starting), its socket
  // goes with it.
  onCleanup(() => abort.abort());
  onMount(() => {
    const ui = {present: setHooks, signal: abort.signal};
    void runLobby(relayUrl(location.search), props.request, ui).then(
      result => props.onBegin(result),
      (err: unknown) =>
        setError(err instanceof Error ? err.message : String(err)),
    );
  });

  return (
    <main class="menu lobby">
      <div class="page">
        <h1>Multiplayer</h1>
        <Show when={hooks()?.view().notice}>
          {notice => <p class="notice">{notice()}</p>}
        </Show>
        <Show
          when={error() === null}
          fallback={
            <>
              <p class="error" role="alert">
                {error()}
              </p>
              <div class="actions">
                <TipButton
                  tip="Try the server again."
                  onClick={() => props.onRetry()}
                >
                  Try again
                </TipButton>
                <TipButton
                  tip="Back to the start screen."
                  onClick={() => props.onLeave()}
                >
                  Back
                </TipButton>
              </div>
            </>
          }
        >
          <Show
            when={seated()}
            fallback={
              <>
                <p>Reaching the server…</p>
                <TipButton
                  tip="Back to the start screen."
                  onClick={() => props.onLeave()}
                >
                  Back
                </TipButton>
              </>
            }
          >
            {room => <Room hooks={room()} onLeave={props.onLeave} />}
          </Show>
        </Show>
        {/* An invitation's link opens here, past the start page, so the
            line on what a finished match is sent to is said here too. */}
        <SharingLine />
      </div>
      <ReplayNotice />
    </main>
  );
}
