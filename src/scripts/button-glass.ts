/**
 * Liquid glass on the buttons: the nav's lens (nav-glass.ts), one SVG filter
 * per button sized to it. On a primary button the lens sits over its Unicorn
 * scene, so the ripples bend and split into colour at the rim; on a secondary
 * one it bends the page behind.
 *
 * Chromium only (SVG filters in backdrop-filter); elsewhere buttons stay flat.
 */
import { fitGlassFilter, glassFilterMarkup, supportsNavGlass, type GlassParams } from './nav-glass';

/** Tuned with the slider panel. px values are for the 1440 design (button 50px tall).
 *  The light on the lip lives in Button.astro (.btn_glass box-shadow). */
export const BUTTON_GLASS: GlassParams = {
  bevel: 0.32, // rim band, of the button height (clamped below)
  bevelMin: 11, // px
  bevelMax: 17, // px
  depth: 1.12, // inward pull at the edge, of the band width
  dispersion: 0.53, // rainbow split at the rim
  soft: 0.47, // 0: circular bevel, 1: even ramp
  blur: 0, // no frosting: the scene keeps all its detail
};

const SVG_NS = 'http://www.w3.org/2000/svg';
let booted = false;

/** px values in BUTTON_GLASS are for the 1440 design, where a button is this tall */
const DESIGN_H = 50;

/** BUTTON_GLASS scaled to a button h px tall, so the lens keeps its proportions */
function glassFor(h: number): GlassParams {
  const k = h / DESIGN_H;
  const P = BUTTON_GLASS;
  return { ...P, bevelMin: P.bevelMin * k, bevelMax: P.bevelMax * k, blur: P.blur * k };
}

export function initButtonGlass() {
  if (booted) return;
  booted = true;
  if (!supportsNavGlass()) return;

  const layers = [...document.querySelectorAll<HTMLElement>('[data-btn-glass]')];
  if (!layers.length) return;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  document.body.append(svg);

  const fit = new Map<Element, { filter: SVGFilterElement; w: number; h: number }>();

  layers.forEach((layer, i) => {
    const id = `btn-glass-${i}`;
    svg.insertAdjacentHTML('beforeend', glassFilterMarkup(id));
    const filter = svg.lastElementChild as SVGFilterElement;
    fit.set(layer, { filter, w: 0, h: 0 });
    layer.style.setProperty('--btn-glass', `url(#${id})`);
  });

  const ro = new ResizeObserver((entries) => {
    for (const e of entries) {
      const f = fit.get(e.target);
      if (!f) continue;
      const w = Math.round(e.contentRect.width);
      const h = Math.round(e.contentRect.height);
      if (w < 2 || h < 2 || (w === f.w && h === f.h)) continue;
      f.w = w;
      f.h = h;
      fitGlassFilter(f.filter, w, h, glassFor(h));
      (e.target as HTMLElement).classList.add('is-liquid');
    }
  });
  layers.forEach((l) => ro.observe(l));
}
