/**
 * Liquid glass on the buttons: the nav's lens (nav-glass.ts), one SVG filter
 * per button sized to it. On a primary button the lens sits over its Unicorn
 * scene, so the ripples bend and split into colour at the rim; on a secondary
 * one it bends the page behind.
 *
 * The lens has a rest and a hover setting. Each filter holds both shapes and
 * blends between them (mixGlass) as the button is hovered, so nothing is
 * rebuilt while it moves.
 *
 * Chromium only (SVG filters in backdrop-filter); elsewhere buttons stay flat.
 */
import { gsap } from './motion';
import { fitGlassMaps, glassFilterMarkup, mixGlass, supportsNavGlass, type GlassParams } from './nav-glass';

/** Tuned with a slider panel, 10 Dec 2026. px values are for the 1440 design (button 50px tall).
 *  The light on the lip lives in Button.astro (.btn_glass box-shadow). */
export const BUTTON_GLASS: GlassParams = {
  bevel: 0.27, // rim band, of the button height (clamped below)
  bevelMin: 15, // px
  bevelMax: 19.5, // px
  depth: 1.12, // inward pull at the edge, of the band width
  dispersion: 0, // rainbow split at the rim
  soft: 0.27, // 0: circular bevel, 1: even ramp
  blur: 0, // no frosting: the scene keeps all its detail
};

/** the lens while hovered (same keys): a wider, stronger rim that splits into colour */
export const BUTTON_GLASS_HOVER: GlassParams = {
  ...BUTTON_GLASS,
  bevel: 0.26,
  bevelMin: 17,
  bevelMax: 17,
  depth: 1.36,
  dispersion: 0.44,
  soft: 0.33,
};

/** s to blend from one to the other */
export const BUTTON_GLASS_MOTION = { time: 0.45 };

type Fit = { filter: SVGFilterElement; w: number; h: number; t: { v: number } };

const SVG_NS = 'http://www.w3.org/2000/svg';
let booted = false;
const fit = new Map<Element, Fit>();

/** px values in the settings are for the 1440 design, where a button is this tall */
const DESIGN_H = 50;

/** settings scaled to a button h px tall, so the lens keeps its proportions */
function glassFor(h: number, P: GlassParams): GlassParams {
  const k = h / DESIGN_H;
  return { ...P, bevelMin: P.bevelMin * k, bevelMax: P.bevelMax * k, blur: P.blur * k };
}

const refit = (f: Fit) => {
  const A = glassFor(f.h, BUTTON_GLASS);
  const B = glassFor(f.h, BUTTON_GLASS_HOVER);
  fitGlassMaps(f.filter, f.w, f.h, A, B);
  mixGlass(f.filter, f.t.v, A, B, f.h);
};
const remix = (f: Fit) => f.w > 1 && mixGlass(f.filter, f.t.v, glassFor(f.h, BUTTON_GLASS), glassFor(f.h, BUTTON_GLASS_HOVER), f.h);

let svg: SVGSVGElement | null = null;
let ro: ResizeObserver | null = null;
let count = 0;

/** give one button's glass layer its lens */
function addButtonGlass(layer: HTMLElement) {
  if (!supportsNavGlass() || fit.has(layer)) return;
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    document.body.append(svg);
    ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        const f = fit.get(e.target);
        if (!f) continue;
        const w = Math.round(e.contentRect.width);
        const h = Math.round(e.contentRect.height);
        if (w < 2 || h < 2 || (w === f.w && h === f.h)) continue;
        f.w = w;
        f.h = h;
        refit(f);
        (e.target as HTMLElement).classList.add('is-liquid');
      }
    });
  }
  const id = `btn-glass-${count++}`;
  svg.insertAdjacentHTML('beforeend', glassFilterMarkup(id));

  // hover blends to the hover lens
  const btn = layer.closest<HTMLElement>('.btn');
  const f: Fit = { filter: svg.lastElementChild as SVGFilterElement, w: 0, h: 0, t: { v: 0 } };
  fit.set(layer, f);
  const to = (v: number) =>
    gsap.to(f.t, { v, duration: BUTTON_GLASS_MOTION.time, ease: 'power2.out', overwrite: true, onUpdate: () => remix(f) });
  if (btn) {
    btn.addEventListener('pointerenter', () => to(1));
    btn.addEventListener('pointerleave', () => to(0));
    btn.addEventListener('focus', () => to(1));
    btn.addEventListener('blur', () => to(0));
  }

  layer.style.setProperty('--btn-glass', `url(#${id})`);
  ro!.observe(layer);
}

export function initButtonGlass() {
  if (booted) return;
  booted = true;
  document.querySelectorAll<HTMLElement>('[data-btn-glass]').forEach(addButtonGlass);
}
