import solid from 'vite-plugin-solid';
import {defineConfig} from 'vitest/config';

// The oracle files only. The game's own suite is `pnpm test` (vite.config.ts)
// and does not pick these up. The view's code reaches the UI's icons, which
// are Solid components.
export default defineConfig({
  plugins: [solid()],
  test: {include: ['oracles/**/*.oracle.ts'], environment: 'node'},
});
