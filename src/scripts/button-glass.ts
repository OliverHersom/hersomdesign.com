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

/** The primary button's lens, tuned with a slider panel, 10 Dec 2026. px values are for the 1440 design (button 50px tall).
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

/** the secondary (outline) button's lens: a thin rim at rest; on hover a
 *  wider, stronger one that splits into colour, lightly frosted */
export const SECONDARY_GLASS: GlassParams = {
  bevel: 0.13,
  bevelMin: 10.5,
  bevelMax: 17,
  depth: 1.05,
  dispersion: 0.08,
  soft: 0.15,
  blur: 0,
};
export const SECONDARY_GLASS_HOVER: GlassParams = {
  bevel: 0.24,
  bevelMin: 18.5,
  bevelMax: 21,
  depth: 1.63,
  dispersion: 0.61,
  soft: 0.41,
  blur: 0.7,
};
export const SECONDARY_GLASS_MOTION = { time: 0.45 };

type Variant = 'primary' | 'secondary';
const LENS: Record<Variant, { rest: GlassParams; hover: GlassParams; motion: { time: number } }> = {
  primary: { rest: BUTTON_GLASS, hover: BUTTON_GLASS_HOVER, motion: BUTTON_GLASS_MOTION },
  secondary: { rest: SECONDARY_GLASS, hover: SECONDARY_GLASS_HOVER, motion: SECONDARY_GLASS_MOTION },
};

type Fit = { filter: SVGFilterElement; w: number; h: number; t: { v: number }; variant: Variant };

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
  const A = glassFor(f.h, LENS[f.variant].rest);
  const B = glassFor(f.h, LENS[f.variant].hover);
  fitGlassMaps(f.filter, f.w, f.h, A, B);
  mixGlass(f.filter, f.t.v, A, B, f.h);
};
const remix = (f: Fit) =>
  f.w > 1 && mixGlass(f.filter, f.t.v, glassFor(f.h, LENS[f.variant].rest), glassFor(f.h, LENS[f.variant].hover), f.h);

/** change one variant's lens on every button now (the slider panel) */
export function retuneButtonGlass(variant: Variant, p: Partial<GlassParams>, hover = false) {
  Object.assign(hover ? LENS[variant].hover : LENS[variant].rest, p);
  fit.forEach((f) => f.variant === variant && f.w > 1 && refit(f));
}

let svg: SVGSVGElement | null = null;
let ro: ResizeObserver | null = null;
let count = 0;

/** give one button's glass layer its lens (also the slider panel's previews) */
export function addButtonGlass(layer: HTMLElement) {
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

  // hover blends to the hover lens; a button held in its hover state (the
  // slider panel's preview) stays there
  const btn = layer.closest<HTMLElement>('.btn');
  const variant: Variant = btn?.classList.contains('btn--secondary') ? 'secondary' : 'primary';
  const rest = btn?.classList.contains('is-hover') ? 1 : 0;
  const f: Fit = { filter: svg.lastElementChild as SVGFilterElement, w: 0, h: 0, t: { v: rest }, variant };
  fit.set(layer, f);
  const to = (v: number) =>
    gsap.to(f.t, { v, duration: LENS[variant].motion.time, ease: 'power2.out', overwrite: true, onUpdate: () => remix(f) });
  if (btn) {
    btn.addEventListener('pointerenter', () => to(1));
    btn.addEventListener('pointerleave', () => to(rest));
    btn.addEventListener('focus', () => to(1));
    btn.addEventListener('blur', () => to(rest));
  }

  layer.style.setProperty('--btn-glass', `url(#${id})`);
  ro!.observe(layer);
}

export function initButtonGlass() {
  if (booted) return;
  booted = true;
  document.querySelectorAll<HTMLElement>('[data-btn-glass]').forEach(addButtonGlass);
}
