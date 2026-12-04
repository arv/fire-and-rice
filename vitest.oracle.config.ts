import {defineConfig} from 'vitest/config';

// The oracle files only. The game's own suite is `pnpm test` (vite.config.ts)
// and does not pick these up.
export default defineConfig({
  test: {include: ['oracles/**/*.oracle.ts'], environment: 'node'},
});
