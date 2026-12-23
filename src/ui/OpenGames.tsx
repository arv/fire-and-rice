/** The start screen's way into a match with other people: host one, join one
 * by its code, or pick one off the server's list. */
import {
  Index,
  Show,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from 'solid-js';
import {listRooms, stashedSeat} from '../net/lobbyClient';
import type {RoomListing} from '../protocol/lobby';
import {relayUrl} from '../protocol/relayUrl';
import {TipButton} from './Tooltip';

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
    <section class="multiplayer" aria-label="Rooms">
      <form
        onSubmit={e => {
          e.preventDefault();
          const wanted = code().trim().toUpperCase();
          if (wanted) props.onJoin(wanted);
        }}
      >
        <TipButton
          tip="Open a room and invite others to it."
          onClick={() => props.onHost()}
        >
          Host a game
        </TipButton>
        <input
          value={code()}
          size={8}
          maxLength={8}
          placeholder="Code"
          aria-label="Room code"
          autocapitalize="characters"
          onInput={e => setCode(e.currentTarget.value)}
        />
        <TipButton
          type="submit"
          tip="Join the room whose code you were given."
          inactive={code().trim() === ''}
        >
          Join
        </TipButton>
      </form>
      <Show when={mine}>
        {seat => (
          <TipButton
            tip="Rejoin that room."
            onClick={() => props.onJoin(seat().code)}
          >
            Return to your match ({seat().code})
          </TipButton>
        )}
      </Show>
      {/* A box of its own, one size whatever the server says, so that the
          shelves below stay put as rooms open and close. */}
      <div class="open-games" aria-label="Open games">
        <Show
          when={rooms()?.length}
          fallback={
            <small>
              {rooms() === undefined
                ? 'Looking for open games…'
                : rooms() === null
                  ? 'The game server cannot be reached.'
                  : 'No open games right now.'}
            </small>
          }
        >
          <ul>
            {/* By position: the list is fetched anew every few seconds, and
                an open tooltip needs its button to stay. */}
            <Index each={rooms()}>
              {room => (
                <li>
                  <TipButton
                    class="open"
                    tip={
                      room().filled >= room().total
                        ? 'The room is full.'
                        : 'Join this room.'
                    }
                    inactive={room().filled >= room().total}
                    onClick={() => props.onJoin(room().code)}
                  >
                    <span>{room().code}</span>
                    <small>
                      {room().filled} of {room().total} seats taken
                      {room().ai > 0 ? `, ${room().ai} computer` : ''} ·{' '}
                      {age(room().ageMs)}
                    </small>
                  </TipButton>
                </li>
              )}
            </Index>
          </ul>
        </Show>
      </div>
    </section>
  );
}
