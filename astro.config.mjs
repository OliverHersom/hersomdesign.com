// @ts-check
import { defineConfig } from 'astro/config';

// Static output: Cloudflare Pages serves /dist straight from its edge,
// no adapter or Worker needed until we add server-rendered routes.
export default defineConfig({
  site: 'https://hersomdesign.com',
  output: 'static',
  trailingSlash: 'never',
  build: {
    format: 'file',
    inlineStylesheets: 'auto',
  },
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  devToolbar: {
    enabled: false,
  },
  image: {
    layout: 'constrained',
  },
});
