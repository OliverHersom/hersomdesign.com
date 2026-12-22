// @ts-check
import { defineConfig } from 'astro/config';

// Static output: Cloudflare Pages serves /dist straight from its edge,
// no adapter or Worker needed until we add server-rendered routes.
// SITE_URL / BASE_PATH are only set by the GitHub Pages preview workflow,
// which serves the site from oliverhersom.github.io/hersomdesign.com.
export default defineConfig({
  site: process.env.SITE_URL || 'https://hersomdesign.com',
  base: process.env.BASE_PATH || '/',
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
  vite: {
    build: {
      // the oldest browsers the CSS is written for. Without it the minifier
      // keeps only one of backdrop-filter / -webkit-backdrop-filter: Safari
      // up to 17 needs the second, everything else the first
      cssTarget: ['chrome111', 'safari16.4', 'firefox128'],
    },
  },
});
