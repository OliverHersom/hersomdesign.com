import { getLenis, prefersReducedMotion } from './motion';
import { createGlass, SMEAR } from './glass';

/** Footer's back-to-top button: Lenis when it runs, native scroll otherwise. */
export function initBackToTop() {
  document.querySelectorAll<HTMLElement>('[data-footer-top]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lenis = getLenis();
      if (lenis) lenis.scrollTo(0, { duration: 1.6 });
      else window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
  });
}

const MAX_DPR = 2;

/** the project images' smear without their glass: no rim, no bend, no lip light */
const NO_RIM = { bevel: 0, bevelMin: 1, bevelMax: 1, depth: 0, specular: 0, maxDpr: MAX_DPR };

/** the wordmark's smear: the project images' to start with, read live */
export const WORDMARK_SMEAR = { ...SMEAR };

/**
 * The big footer wordmark reacts to the pointer like the project images: the
 * hover smear from glass.ts (fine pointers only). The SVG is drawn into a 2D
 * canvas at its size on screen, which the smear refracts; the canvas is drawn
 * again when the wordmark changes size.
 */
export function initWordmarkSmear() {
  const host = document.querySelector<HTMLElement>('[data-footer-mark]');
  const mark = host?.querySelector<SVGElement>('svg');
  const url = host?.dataset.footerMark;
  if (!host || !mark || !url) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const img = new Image();
  img.decoding = 'async';
  img.src = url;

  const src = document.createElement('canvas');
  const ctx = src.getContext('2d');
  if (!ctx) return;
  let version = 0;
  let size = '';

  const paint = () => {
    if (!img.complete || !img.naturalWidth) return;
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const r = mark.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    const next = `${w}x${h}`;
    if (next === size) return;
    size = next;
    src.width = w;
    src.height = h;
    ctx.drawImage(img, 0, 0, w, h);
    version++;
  };

  img.addEventListener('load', () => {
    paint();
    createGlass({
      host,
      mount: (c) => host.append(c),
      source: () => (paint(), src),
      version: () => version,
      box: () => mark as unknown as HTMLElement,
      transparent: true,
      smear: host,
      tune: NO_RIM,
      smearTune: WORDMARK_SMEAR,
    });
  });

  // temporary: sliders for the smear (dev server only)
  if (import.meta.env.DEV) import('./smear-tuner').then((m) => m.initSmearTuner(WORDMARK_SMEAR));
}
