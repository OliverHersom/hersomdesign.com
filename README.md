# hersomdesign.com

Studio site built with **Astro** (static), **GSAP** (ScrollTrigger, SplitText, CustomEase), **Lenis** smooth scroll and **Unicorn Studio** WebGL scenes. Deployed on **Cloudflare Pages**.

## Develop

```bash
npm install
npm run dev      # http://localhost:4321
npm run build    # -> dist/
npm run preview
```

## Structure

```
src/
  styles/tokens.css        Figma variables -> CSS custom properties (type scale, colors, layout, easing)
  styles/global.css        reset, base, Lenis styles
  scripts/motion.ts        single GSAP + Lenis instance, shared RAF, house eases (hd.out / hd.inOut)
  scripts/floating-navbar.ts  dock-to-pill navbar logic
  components/Navbar.astro
  components/Hero.astro
  components/UnicornScene.astro  poster-first, idle-loaded Unicorn Studio scene
  components/Button.astro
  layouts/Base.astro
public/
  fonts/                   self-hosted Rale Grotesk Base (woff2)
  vendor/                  self-hosted Unicorn Studio runtime (versioned filename)
  _headers                 Cloudflare cache + security headers
```

## Performance notes

- Zero framework JS: Astro ships only the component scripts, bundled once.
- Fonts preloaded, `font-display: swap`; hero text splits after `document.fonts.ready` so lines never reflow.
- Unicorn runtime (~210 KB) loads on idle after `load`; an AVIF poster paints first and crossfades out. Reduced-motion / Save-Data visitors keep the poster.
- Images go through `astro:assets` (AVIF/WebP, responsive widths).
- Hashed `/_astro/*`, `/fonts/*`, `/vendor/*` are cached immutable for a year.

## Updating the Unicorn runtime

Match the version shown in the Unicorn Studio embed panel:

```bash
curl -L https://cdn.jsdelivr.net/gh/hiunicornstudio/unicornstudio.js@vX.Y.Z/dist/unicornStudio.umd.js -o public/vendor/unicornStudio-X.Y.Z.umd.js
```

then update `RUNTIME` in `src/components/UnicornScene.astro`.

## Cloudflare Pages

Connect the GitHub repo in Cloudflare dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git:

| Setting                | Value           |
| ---------------------- | --------------- |
| Framework preset       | Astro           |
| Build command          | `npm run build` |
| Build output directory | `dist`          |
| Env var `NODE_VERSION` | `22`            |

Every push to `main` deploys production; every other branch gets a preview URL.
