import {expect, test} from 'vitest';
import {precached} from './swPlugin.ts';

test('the shell leaves out what the host never serves as a file', () => {
  // Cloudflare answers /_headers with the document, and the install fails.
  expect(precached('/_headers')).toBe(false);
  expect(precached('/_redirects')).toBe(false);
  expect(precached('/sw.js')).toBe(false);
  expect(precached('/assets/index-abc.js.map')).toBe(false);
  expect(precached('/art/pack.bin')).toBe(false);
});

test('the shell keeps the game', () => {
  expect(precached('/index.html')).toBe(true);
  expect(precached('/assets/index-abc.js')).toBe(true);
  expect(precached('/fonts/a_headers.woff2')).toBe(true);
});
