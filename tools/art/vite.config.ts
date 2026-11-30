/**
 * The art preview's own dev server. It serves the licensed Synty art from a
 * private folder outside every git checkout, to this machine only, and only
 * while developing: nothing here is part of a build.
 *
 *   pnpm exec vite --config tools/art/vite.config.ts
 *
 * The folders, and how to move them, are in build/privateArtPlugin.ts, which
 * the game's dev server uses too.
 */
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import {privateArtPlugins} from '../../build/privateArtPlugin.ts';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [privateArtPlugins()],
  server: {
    host: 'localhost',
    port: process.env.PORT ? Number(process.env.PORT) : 5190,
  },
});
