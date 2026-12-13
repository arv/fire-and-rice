/**
 * The Workers runtime's WebSocket, as the relay drives a socket, and what
 * the Worker tells its objects about the client behind one.
 */
import type {ClientFields} from '../src/event.ts';
import type {Conn, Relay, RelaySocket} from '../src/relay.ts';
import type {Place} from './region.ts';

/** The client as the Worker saw it, handed to an object in this header. The
 * Worker overwrites whatever a caller sent under the name: objects are only
 * reached through the Worker, so the header is always its word. */
export const CLIENT_HEADER = 'x-serf-client';

/** The display name of the account behind a lobby socket, URI-encoded,
 * handed to the lobby object in this header. Absent for a guest. Like
 * CLIENT_HEADER, the Worker sets or deletes it on every socket. Kept out of
 * the client fields, which are logged. */
export const NAME_HEADER = 'x-serf-name';

/** What the Worker knows about a client: Cloudflare's reading of the
 * request, never anything the client claimed about itself. */
export interface WorkerClient extends ClientFields {
  country?: string;
  continent?: string;
  city?: string;
  /** The Cloudflare data centre the client came in through. */
  colo?: string;
  lat?: number;
  lon?: number;
}

/** The fields worth logging and placing a match by, from a request that
 * has just reached the Worker. */
export function workerClient(request: Request): WorkerClient {
  const cf = request.cf;
  const client: WorkerClient = {
    // Cloudflare writes it, and nothing reaches a Worker except through
    // Cloudflare: here, unlike behind Railway, it is simply the address.
    ip: request.headers.get('cf-connecting-ip') ?? 'unknown',
    ua: request.headers.get('user-agent') ?? '',
  };
  if (!cf) return client;
  const text = (v: unknown): string | undefined =>
    typeof v === 'string' && v.length > 0 ? v : undefined;
  const country = text(cf.country);
  const continent = text(cf.continent);
  const city = text(cf.city);
  const colo = text(cf.colo);
  const lat = Number(cf.latitude);
  const lon = Number(cf.longitude);
  if (country) client.country = country;
  if (continent) client.continent = continent;
  if (city) client.city = city;
  if (colo) client.colo = colo;
  if (Number.isFinite(lat) && Number.isFinite(lon) && cf.latitude != null) {
    client.lat = lat;
    client.lon = lon;
  }
  return client;
}

/** The client an object was handed, or a bare one if the header is missing
 * or unreadable (it never is from the Worker; this keeps a bad one from
 * costing the connection). */
export function clientFromHeader(request: Request): WorkerClient {
  const raw = request.headers.get(CLIENT_HEADER);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as WorkerClient;
      if (typeof parsed.ip === 'string' && typeof parsed.ua === 'string')
        return parsed;
    } catch {
      // Fall through to the bare client.
    }
  }
  return {ip: 'unknown', ua: request.headers.get('user-agent') ?? ''};
}

/** The name an object was handed, if any. */
export function nameFromHeader(request: Request): string | undefined {
  const raw = request.headers.get(NAME_HEADER);
  if (raw === null) return undefined;
  try {
    return decodeURIComponent(raw);
  } catch {
    return undefined;
  }
}

export function placeOf(client: WorkerClient): Place | undefined {
  return client.lat !== undefined && client.lon !== undefined
    ? {lat: client.lat, lon: client.lon}
    : undefined;
}

/**
 * A server-side socket as the relay drives one. The runtime keeps no count
 * of bytes waiting to go out, so the relay's backpressure (sync.ts) never
 * trips here and a stalled client is cut only when the runtime itself
 * gives up on it.
 */
class WorkerSocket implements RelaySocket {
  readonly #ws: WebSocket;

  constructor(ws: WebSocket) {
    this.#ws = ws;
  }

  get readyState(): number {
    return this.#ws.readyState;
  }

  get bufferedAmount(): number {
    return 0;
  }

  send(data: string | Uint8Array): void {
    try {
      this.#ws.send(data);
    } catch {
      // Closed under us: the 'close' event does the bookkeeping.
    }
  }

  close(): void {
    try {
      this.#ws.close(1000);
    } catch {
      // Already closed.
    }
  }

  terminate(): void {
    try {
      this.#ws.close(1011, 'stalled');
    } catch {
      // Already closed.
    }
  }
}

/**
 * Upgrade a request to a socket the relay owns: messages in, the close
 * handed over once. Returns the 101 response for the Worker to send back.
 */
export function acceptRelaySocket(
  request: Request,
  relay: Relay,
  onClose?: (conn: Conn) => void,
): Response {
  const pair = new WebSocketPair();
  const [client, server] = [pair[0], pair[1]];
  // Binary frames as bytes. On recent compatibility dates the runtime
  // follows the web standard and hands them over as Blobs, which the
  // relay would read as frames it does not know.
  server.binaryType = 'arraybuffer';
  server.accept();
  const socket = new WorkerSocket(server);
  const conn = relay.open(
    socket,
    clientFromHeader(request),
    nameFromHeader(request),
  );
  server.addEventListener('message', event => {
    const data = event.data;
    relay.message(
      conn,
      typeof data === 'string' ? data : new Uint8Array(data as ArrayBuffer),
    );
  });
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    relay.close(conn);
    onClose?.(conn);
  };
  server.addEventListener('close', close);
  server.addEventListener('error', close);
  return new Response(null, {status: 101, webSocket: client});
}
