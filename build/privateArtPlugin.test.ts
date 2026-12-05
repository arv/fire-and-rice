import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PassThrough} from 'node:stream';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {artHome, isLoopback, privateArtPlugins} from './privateArtPlugin.ts';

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
      if (!plugin.configureServer) continue;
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

  const ask = (
    url: string,
    address = '127.0.0.1',
    mount = '/art',
  ): Promise<number> =>
    new Promise(done => {
      const res = Object.assign(new PassThrough(), {
        statusCode: 200,
        setHeader: () => {},
      });
      res.on('finish', () => done(res.statusCode));
      res.resume();
      handlers.get(mount)!(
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

  // No variable moves this folder: it is the checkout's own synty/ui.
  it('serves the interface’s art the same way', async () => {
    expect(await ask('/ui.bin', '127.0.0.1', '/uiart')).toBe(200);
    expect(await ask('/ui.bin', '192.168.1.20', '/uiart')).toBe(403);
    expect(await ask('/', '127.0.0.1', '/uiart')).toBe(404);
    expect(await ask('/missing.bin', '127.0.0.1', '/uiart')).toBe(404);
  });

  it('is only there while developing', () => {
    const applies = privateArtPlugins().map(p => p.apply);
    expect(applies).toEqual(['serve', 'serve', 'serve', 'serve']);
  });
});

describe('artHome', () => {
  let temp = '';
  beforeAll(() => {
    temp = mkdtempSync(join(tmpdir(), 'art-home-'));
    // A main checkout with the art, and a worktree of it without.
    const gitDir = join(temp, 'main', '.git', 'worktrees', 'other');
    mkdirSync(gitDir, {recursive: true});
    mkdirSync(join(temp, 'main', 'synty'));
    writeFileSync(join(gitDir, 'commondir'), '../..\n');
    mkdirSync(join(temp, 'other'));
    writeFileSync(join(temp, 'other', '.git'), `gitdir: ${gitDir}\n`);
  });
  afterAll(() => rmSync(temp, {recursive: true, force: true}));

  it('is the checkout’s own folder', () => {
    const main = join(temp, 'main');
    expect(artHome(main)).toBe(join(main, 'synty'));
  });

  it('is the main checkout’s, from a worktree', () => {
    expect(artHome(join(temp, 'other'))).toBe(join(temp, 'main', 'synty'));
  });

  it('is its own, with no art anywhere to point at', () => {
    expect(artHome(temp)).toBe(join(temp, 'synty'));
  });
});
