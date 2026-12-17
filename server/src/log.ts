import type {IncomingMessage} from 'node:http';
import {BlockList, isIP} from 'node:net';
import type {ClientFields} from './event.ts';

/**
 * Whether anything in front of this process is writing the forwarded
 * headers, and so whether they are evidence or just something the caller
 * typed.
 *
 * Behind a proxy they are evidence: the proxy appends the peer it
 * actually accepted, and a client cannot append after it. Run directly —
 * `node server/src/index.ts` on a public port, which the README documents
 * as a way to run this — nothing appends anything, and X-Forwarded-For is
 * whatever the request felt like claiming. Believing it there hands every
 * request a fresh identity for the asking, which costs the per-address
 * upload budget (replayUploads.ts) the whole of what it is for.
 *
 * So the headers are disbelieved unless SERF_TRUST_PROXY says a proxy is
 * in front.
 */
function trustsProxyHeaders(): boolean {
  const flag = process.env.SERF_TRUST_PROXY;
  return (
    flag !== undefined &&
    flag !== '' &&
    flag !== '0' &&
    flag.toLowerCase() !== 'false'
  );
}

/**
 * Cloudflare's own addresses, as it publishes them
 * (https://www.cloudflare.com/ips/). A request the proxy accepted from one
 * of these came through Cloudflare, and only then is CF-Connecting-IP
 * something Cloudflare wrote rather than something the caller typed.
 */
const CLOUDFLARE = new BlockList();
for (const [net, prefix] of [
  ['173.245.48.0', 20],
  ['103.21.244.0', 22],
  ['103.22.200.0', 22],
  ['103.31.4.0', 22],
  ['141.101.64.0', 18],
  ['108.162.192.0', 18],
  ['190.93.240.0', 20],
  ['188.114.96.0', 20],
  ['197.234.240.0', 22],
  ['198.41.128.0', 17],
  ['162.158.0.0', 15],
  ['104.16.0.0', 13],
  ['104.24.0.0', 14],
  ['172.64.0.0', 13],
  ['131.0.72.0', 22],
] as const)
  CLOUDFLARE.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['2400:cb00::', 32],
  ['2606:4700::', 32],
  ['2803:f800::', 32],
  ['2405:b500::', 32],
  ['2405:8100::', 32],
  ['2a06:98c0::', 29],
  ['2c0f:f248::', 32],
] as const)
  CLOUDFLARE.addSubnet(net, prefix, 'ipv6');

function isCloudflare(ip: string | undefined): boolean {
  if (ip === undefined) return false;
  const family = isIP(ip);
  return family !== 0 && CLOUDFLARE.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * The address the trusted proxy itself saw the request arrive from: the
 * one hop in the forwarded chain that the caller had no hand in, the last
 * entry, which that proxy appended. Everything to its left is the
 * caller's own writing.
 */
function proxyPeer(req: IncomingMessage): string | undefined {
  const chain = forwardedChain(req);
  return chain[chain.length - 1];
}

/**
 * Whether Cloudflare was a hop this request really took, and so whether
 * the CF-* headers on it are Cloudflare's word rather than the caller's.
 * True only when the peer the proxy recorded is an address Cloudflare
 * owns — never on the strength of an entry the caller could have written,
 * and never with no proxy to have recorded anything.
 */
export function cameThroughCloudflare(req: IncomingMessage): boolean {
  return trustsProxyHeaders() && isCloudflare(proxyPeer(req));
}

/** One header as a single trimmed value, or undefined when it is absent,
 * repeated, or nothing but spaces — none of which is an address. */
function headerValue(req: IncomingMessage, name: string): string | undefined {
  const raw = req.headers[name];
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  return value.length > 0 ? value : undefined;
}

/**
 * The address the request came from. With no proxy to credit, that is the
 * socket peer: the only address the process actually observed.
 *
 * Behind a proxy we believe, the peer is that proxy and the client rides
 * in a header. The one entry worth believing is the peer the proxy itself
 * recorded (proxyPeer). Getting the position wrong is quiet: every line
 * still carries an address, just not the player's, and every player comes
 * to share one upload budget.
 *
 * When that peer is Cloudflare, the visitor is one hop further out, in
 * CF-Connecting-IP — which Cloudflare overwrites, so it is believed, but
 * only then. A caller who reaches the origin some other way can type the
 * header but cannot make the proxy record a Cloudflare peer.
 *
 * X-Real-IP is only the fallback for a configured proxy that sent no chain
 * at all: nothing appends to it, so one that arrives carrying a value is
 * indistinguishable from one the proxy wrote.
 */
export function clientIp(req: IncomingMessage): string {
  if (trustsProxyHeaders()) {
    const peer = proxyPeer(req);
    const visitor = headerValue(req, 'cf-connecting-ip');
    if (visitor !== undefined && cameThroughCloudflare(req)) return visitor;
    if (peer) return peer;
    const real = headerValue(req, 'x-real-ip');
    if (real !== undefined) return real;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

/**
 * X-Forwarded-For as a list of hops. Node joins repeated headers into one
 * comma-separated string, so the array arm is only ever belt and braces —
 * but it lives here, in one place, so that everything reading the chain
 * reads the same chain.
 */
function forwardedChain(req: IncomingMessage): string[] {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
  if (!raw) return [];
  return raw
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

export function clientFields(req: IncomingMessage): ClientFields {
  const chain = forwardedChain(req);
  const fields: ClientFields = {
    ip: clientIp(req),
    ua: req.headers['user-agent'] ?? '',
  };
  // Only when it says something the ip does not: more than one hop behind
  // a proxy we believe, and any hop at all when we do not, since a claim
  // that was disbelieved is the most interesting thing about the request
  // that made it and the one a log would otherwise lose.
  if (chain.length > 1 || (chain.length === 1 && chain[0] !== fields.ip))
    fields.forwardedFor = chain.join(', ');
  return fields;
}
