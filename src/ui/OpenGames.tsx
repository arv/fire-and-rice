/** The start screen's way into a match with other people: host one, join one
 * by its code, or pick one off the server's list. */
import {For, Show, createSignal, onCleanup, onMount, type JSX} from 'solid-js';
import {listRooms, relayUrl, stashedSeat} from '../net/lobbyClient';
import type {RoomListing} from '../protocol/lobby';

/** How often the list of open games is asked for. */
const POLL_MS = 3000;

const age = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000);
  return minutes < 1 ? 'new' : `${minutes} min`;
};

export function OpenGames(props: {
  onHost: () => void;
  onJoin: (code: string) => void;
}): JSX.Element {
  const [code, setCode] = createSignal('');
  /** Undefined until the first answer; null while there is no server. */
  const [rooms, setRooms] = createSignal<RoomListing[] | null>();
  const mine = stashedSeat();

  onMount(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async (): Promise<void> => {
      if (!document.hidden) {
        const list = await listRooms(relayUrl(location.search));
        if (gone) return;
        setRooms(list);
      }
      timer = setTimeout(() => void poll(), POLL_MS);
    };
    void poll();
    onCleanup(() => {
      gone = true;
      clearTimeout(timer);
    });
  });

  return (
    <section class="multiplayer">
      <h2>Multiplayer</h2>
      <form
        onSubmit={e => {
          e.preventDefault();
          const wanted = code().trim().toUpperCase();
          if (wanted) props.onJoin(wanted);
        }}
      >
        <button type="button" onClick={props.onHost}>
          Host a game
        </button>
        <input
          value={code()}
          size={8}
          maxLength={8}
          placeholder="Code"
          aria-label="Room code"
          autocapitalize="characters"
          onInput={e => setCode(e.currentTarget.value)}
        />
        <button type="submit" disabled={code().trim() === ''}>
          Join
        </button>
      </form>
      <Show when={mine}>
        {seat => (
          <button type="button" onClick={() => props.onJoin(seat().code)}>
            Return to your match ({seat().code})
          </button>
        )}
      </Show>
      <Show when={rooms() === null}>
        <small>The game server cannot be reached.</small>
      </Show>
      <Show when={rooms()?.length === 0}>
        <small>No open games right now.</small>
      </Show>
      <Show when={rooms()?.length}>
        <ul>
          <For each={rooms()}>
            {room => (
              <li>
                <button
                  type="button"
                  class="open"
                  disabled={room.filled >= room.total}
                  onClick={() => props.onJoin(room.code)}
                >
                  <span>{room.code}</span>
                  <small>
                    {room.filled} of {room.total} seats taken
                    {room.ai > 0 ? `, ${room.ai} computer` : ''} ·{' '}
                    {age(room.ageMs)}
                  </small>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
