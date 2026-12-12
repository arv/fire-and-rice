import {defineWranglerConfig} from 'wrangler/experimental-config';

/** What cf's Wrangler bundler needs beyond cloudflare.config.ts. */
export default defineWranglerConfig({
  assetsDirectory: '../dist',
});
