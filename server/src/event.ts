/** The server's structured event log: portable, so the Node relay and the
 * Worker share it. log.ts adds what Node's own requests say about a client. */

/**
 * Structured event log for the things an operator wants to count and look
 * up later: who connected, from where, which rooms were made, and every
 * multiplayer match that started. One JSON object per line on stdout, which
 * is what Cloudflare's Workers logs index — `level` and `message` are the
 * keys it recognizes, and every other key becomes a filterable attribute
 * (`@event:match_start`, `@ip:1.2.3.4`). Plain text keeps working for the
 * lines that are only ever read by a human (`[serf] ...`), so those stay
 * as they are.
 */

export type LogEvent =
  /** A WebSocket client arrived. Every room action below carries its ip. */
  | 'connect'
  /** ...and left. Says how long it stayed and which room it was in. */
  | 'disconnect'
  /** The game's document was served: a person opened the page. Solo play
   * never touches the socket, so this is the only trace of most visits. */
  | 'page_view'
  | 'room_create'
  | 'room_join'
  /** The host listed the room or took it off the list, from the council. */
  | 'room_visibility'
  | 'rejoin'
  /** A multiplayer match began. Count these to count games. */
  | 'match_start'
  /** A host's start was refused: their address began START_LIMIT matches
   * within the window (relay.ts). */
  | 'start_refused'
  /** One was decided. */
  | 'match_end'
  /** A client handed up a finished match's recording — filed, or refused.
   * Solo play's only line in this log besides its page view, and the one
   * that says a game was actually played. */
  | 'replay_upload';

export type LogFields = Record<string, unknown>;

/** One line on stdout, in Node and in a Worker alike (whose console is
 * what `cf` tails and the dashboard's logs read). */
const stdout = (line: string): void => console.log(line);

/** Swappable for tests; production writes to stdout. */
let sink: (line: string) => void = stdout;

export function setLogSink(next: ((line: string) => void) | null): void {
  sink = next ?? stdout;
}

/** The keys the line's own shape owns. An event that names one of these
 * would rewrite the very fields the log explorer filters and groups on,
 * so the fixed values win and the caller's copy is dropped. */
const RESERVED = new Set(['level', 'time', 'message', 'event']);

export function formatLogLine(
  event: LogEvent,
  message: string,
  fields: LogFields,
): string {
  // Fixed keys first so the line reads the same way every time, then the
  // event's own. `event` last among the fixed ones because it is the key
  // an operator filters on and it should sit next to what describes it.
  const own: LogFields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!RESERVED.has(key)) own[key] = value;
  }
  return JSON.stringify({
    level: 'info',
    time: new Date().toISOString(),
    message,
    event,
    ...own,
  });
}

export function logEvent(
  event: LogEvent,
  message: string,
  fields: LogFields = {},
): void {
  sink(formatLogLine(event, message, fields));
}

/** What a request says about the client, as the fields every event with a
 * request behind it carries. The user agent is kept whole: it is the one
 * clue to phone vs. desktop, and to a script that is not a browser. */
export interface ClientFields extends LogFields {
  ip: string;
  ua: string;
  /** The whole X-Forwarded-For chain, present only when it has more than
   * one hop — one hop is the ip already logged. */
  forwardedFor?: string;
}
