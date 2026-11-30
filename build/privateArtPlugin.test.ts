import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PassThrough} from 'node:stream';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {isLoopback, privateArtPlugins} from './privateArtPlugin.ts';

describe('isLoopback', () => {
  it('knows this machine’s own addresses', () => {
    expect(isLoopback('127.0.0.1')).toBe(true);
    expect(isLoopback('::1')).toBe(true);
    expect(isLoopback('::ffff:127.0.0.1')).toBe(true);
  });

  it('refuses the network', () => {
    expect(isLoopback('192.168.1.20')).toBe(false);
    expect(isLoopback('::ffff:10.0.0.4')).toBe(false);
    expect(isLoopback('fe80::1')).toBe(false);
    expect(isLoopback(undefined)).toBe(false);
  });
});

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

describe('the private art server', () => {
  let root = '';
  const handlers = new Map<string, Handler>();

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'art-plugin-'));
    mkdirSync(join(root, 'art'));
    writeFileSync(join(root, 'art', 'piece.glb'), 'glb');
    writeFileSync(join(root, 'art', 'notes.txt'), 'no');
    writeFileSync(join(root, 'secret.json'), '{}');
    vi.stubEnv('SERF_ART_DIR', join(root, 'art'));
    for (const plugin of privateArtPlugins()) {
      const configure = plugin.configureServer as (server: unknown) => void;
      configure({
        middlewares: {
          use: (mount: string, handler: Handler) =>
            handlers.set(mount, handler),
        },
      });
    }
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(root, {recursive: true, force: true});
  });

  const ask = (url: string, address = '127.0.0.1'): Promise<number> =>
    new Promise(done => {
      const res = Object.assign(new PassThrough(), {
        statusCode: 200,
        setHeader: () => {},
      });
      res.on('finish', () => done(res.statusCode));
      res.resume();
      handlers.get('/art')!(
        {url, socket: {remoteAddress: address}} as unknown as IncomingMessage,
        res as unknown as ServerResponse,
      );
    });

  it('serves the art to this machine only', async () => {
    expect(await ask('/piece.glb')).toBe(200);
    expect(await ask('/piece.glb', '192.168.1.20')).toBe(403);
  });

  it('serves nothing else', async () => {
    expect(await ask('/')).toBe(404);
    expect(await ask('/notes.txt')).toBe(404);
    expect(await ask('/missing.glb')).toBe(404);
    expect(await ask('/..%2Fsecret.json')).toBe(404);
    expect(await ask('/%2e%2e/secret.json')).toBe(404);
  });

  it('is only there while developing', () => {
    expect(privateArtPlugins().map(p => p.apply)).toEqual(['serve', 'serve']);
  });
});
