/**
 * Floating navbar.
 *
 * The bar is always a pill and never hides. Once the page scrolls past the
 * threshold, Contact pulls out of the pill and becomes a button of its own
 * just right of it; scrolling back to the top lets it flow back in.
 *
 * The "liquid" part: the pill and the Contact button are two shapes in a goo
 * layer (blur + alpha threshold, #nav-goo), so while they part they stretch
 * into each other, neck and snap apart. The contact shape's edges run on
 * different eases (its right edge leads, its left edge follows late and
 * overshoots), so it stretches like a drop and settles with a little squash.
 *
 * Glass: each shape has a lens behind it (Chromium: the liquid-glass SVG
 * filter from nav-glass.ts; elsewhere a frosted blur). Lenses follow the
 * shapes; their maps are stretched during the move and rebuilt at the end.
 */
import { gsap, ScrollTrigger } from './motion';
import { placeNavGlass, supportsNavGlass } from './nav-glass';

type Box = { x: number; w: number };
type Geo = {
  top: number;
  h: number;
  mainA: Box;
  mainB: Box;
  ctaA: Box;
  ctaB: Box;
  shift: number;
  ctaC: number; // Contact's centre at rest in the pill
};

const HYSTERESIS = 24;
const CTA_PAD_X = 28;
const GAP = 8; // px between the pill and the detached button
// goo blur (stdDeviation): full while the shapes part, eased out at the end
// so two shapes this close don't stay melted together
const GOO = 9;
const GOO_REST = 0.01;
const RESIZE_DEBOUNCE = 150;

export function initFloatingNavbar(header: HTMLElement) {
  const row = header.querySelector<HTMLElement>('[data-nav-row]');
  const cta = header.querySelector<HTMLElement>('[data-nav-cta]');
  const edge = header.querySelector<HTMLElement>('[data-nav-edge]');
  const shifters = Array.from(header.querySelectorAll<HTMLElement>('[data-nav-shift]'));
  const blobMain = header.querySelector<HTMLElement>('[data-nav-blob="main"]');
  const blobCta = header.querySelector<HTMLElement>('[data-nav-blob="cta"]');
  const lensMain = header.querySelector<HTMLElement>('[data-nav-glass="main"]');
  const lensCta = header.querySelector<HTMLElement>('[data-nav-glass="cta"]');
  const filterMain = header.querySelector<SVGFilterElement>('[data-nav-glass-filter="main"]');
  const filterCta = header.querySelector<SVGFilterElement>('[data-nav-glass-filter="cta"]');
  if (!row || !cta || !edge || !blobMain || !blobCta || !lensMain || !lensCta || !shifters.length) return null;
  const liquidOk = !!filterMain && !!filterCta && supportsNavGlass();

  const threshold = parseFloat(header.dataset.detachThreshold ?? '80');
  const duration = parseFloat(header.dataset.detachDuration ?? '0.9');
  const releaseAt = Math.max(1, threshold - HYSTERESIS);

  // left / right edges of both shapes, and the goo blur
  const st = { mainL: 0, mainR: 0, ctaL: 0, ctaR: 0, goo: GOO };
  const gooBlur = header.querySelector('#nav-goo feGaussianBlur');

  let geo: Geo;
  let tl: gsap.core.Timeline | null = null;
  let trigger: ScrollTrigger | null = null;
  let isDetached = false;
  let reducedMotion = false;
  let liquid = false;
  let ready = false;
  let lastWidth = 0;
  let resizeTimer: number | undefined;

  function measure(): Geo {
    gsap.set([...shifters, cta], { x: 0 });
    const r = row!.getBoundingClientRect();
    const c = cta!.getBoundingClientRect();
    // what sits left of Contact in the row (the language switch)
    const prev = shifters[shifters.length - 1].getBoundingClientRect();
    const d = c.right - prev.right; // the row gets this much shorter without Contact
    const ctaW = c.width + CTA_PAD_X * 2;
    const right = edge!.getBoundingClientRect().left;

    // the pill stays centred with the button just right of it; where that
    // would run past the page margin (narrow screens) both move left
    const mainW = r.width - d;
    let mainBx = r.left + d / 2;
    mainBx -= Math.max(0, mainBx + mainW + GAP + ctaW - right);
    const ctaB = { x: mainBx + mainW + GAP, w: ctaW };

    return {
      top: r.top,
      h: r.height,
      mainA: { x: r.left, w: r.width },
      mainB: { x: mainBx, w: mainW },
      // around Contact inside the pill, so the goo shows one shape
      ctaA: { x: c.left - CTA_PAD_X, w: ctaW },
      ctaB,
      shift: mainBx - r.left,
      ctaC: c.left + c.width / 2,
    };
  }

  function sizeLens(lens: HTMLElement, filter: SVGFilterElement | null, b: Box) {
    if (liquid && filter) placeNavGlass(lens, filter, b.x, geo.top, b.w, geo.h);
    else Object.assign(lens.style, { left: `${b.x}px`, top: `${geo.top}px`, width: `${b.w}px`, height: `${geo.h}px` });
  }

  function place(el: HTMLElement, l: number, r: number, filter?: SVGFilterElement | null) {
    const w = Math.max(0, r - l);
    el.style.left = `${l}px`;
    el.style.width = `${w}px`;
    // stretch the lens map with the shape until it is rebuilt at rest
    if (filter && liquid) filter.querySelector('feImage')?.setAttribute('width', String(Math.max(2, Math.round(w))));
  }

  function render() {
    place(blobMain!, st.mainL, st.mainR);
    place(lensMain!, st.mainL, st.mainR, filterMain);
    place(blobCta!, st.ctaL, st.ctaR);
    place(lensCta!, st.ctaL, st.ctaR, filterCta);
    // one layer of glass everywhere: the contact lens is cut where it would
    // lie over the pill's lens (stacked, the two read darker there)
    const cut = Math.min(Math.max(0, st.mainR - st.ctaL), Math.max(0, st.ctaR - st.ctaL));
    lensCta!.style.clipPath = cut > 0 ? `inset(0 0 0 ${cut.toFixed(1)}px)` : '';
    gooBlur?.setAttribute('stdDeviation', st.goo.toFixed(2));
    // the label rides in the middle of its drop
    gsap.set(cta, { x: (st.ctaL + st.ctaR) / 2 - geo.ctaC });
  }

  /** rebuild both lenses for the state the bar has come to rest in */
  function settle() {
    sizeLens(lensMain!, filterMain, isDetached ? geo.mainB : geo.mainA);
    sizeLens(lensCta!, filterCta, isDetached ? geo.ctaB : geo.ctaA);
    render();
  }

  function setState(p: 0 | 1) {
    const m = p ? geo.mainB : geo.mainA;
    const c = p ? geo.ctaB : geo.ctaA;
    Object.assign(st, { mainL: m.x, mainR: m.x + m.w, ctaL: c.x, ctaR: c.x + c.w, goo: p ? GOO_REST : GOO });
  }

  function build() {
    const { mainA, mainB, ctaA, ctaB } = geo;
    tl = gsap.timeline({
      paused: true,
      onUpdate: render,
      onComplete: settle,
      onReverseComplete: settle,
    });

    // the pill closes up around the gap Contact leaves, staying centred
    tl.fromTo(
      st,
      { mainL: mainA.x, mainR: mainA.x + mainA.w },
      { mainL: mainB.x, mainR: mainB.x + mainB.w, duration: duration * 0.6, ease: 'hd.inOut' },
      duration * 0.06,
    )
      .fromTo(shifters, { x: 0 }, { x: geo.shift, duration: duration * 0.6, ease: 'hd.inOut' }, duration * 0.06)
      // the drop: right edge leads, left edge lets go late and overshoots
      .fromTo(st, { ctaR: ctaA.x + ctaA.w }, { ctaR: ctaB.x + ctaB.w, duration: duration * 0.72, ease: 'hd.inOut' }, 0)
      .fromTo(st, { ctaL: ctaA.x }, { ctaL: ctaB.x, duration: duration * 0.72, ease: 'back.out(1.5)' }, duration * 0.24)
      // the neck thins and snaps once the button is nearly in place
      .fromTo(st, { goo: GOO }, { goo: GOO_REST, duration: duration * 0.45, ease: 'power2.in' }, duration * 0.5);
  }

  function detach() {
    if (isDetached) return;
    isDetached = true;
    header.classList.add('is-detached');
    if (reducedMotion) {
      tl!.progress(1, true);
      settle();
    } else tl!.play();
  }

  function attach() {
    if (!isDetached) return;
    isDetached = false;
    header.classList.remove('is-detached');
    if (reducedMotion) {
      tl!.progress(0, true);
      settle();
    } else tl!.reverse();
  }

  function setup() {
    trigger?.kill();
    tl?.kill();

    liquid = liquidOk && !reducedMotion;
    header.classList.toggle('has-liquid', liquid);

    geo = measure();
    build();
    lastWidth = header.getBoundingClientRect().width;

    const y = window.scrollY;
    isDetached = isDetached ? y >= releaseAt : y >= threshold;
    header.classList.toggle('is-detached', isDetached);
    tl!.progress(isDetached ? 1 : 0, true);
    setState(isDetached ? 1 : 0);
    settle();

    trigger = ScrollTrigger.create({
      start: 0,
      end: 'max',
      onUpdate(self) {
        const s = self.scroll();
        if (!isDetached && s >= threshold) detach();
        else if (isDetached && s < releaseAt) attach();
      },
    });
  }

  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      // height-only resizes (mobile URL bar) keep the geometry
      if (header.getBoundingClientRect().width !== lastWidth) setup();
    }, RESIZE_DEBOUNCE);
  }
  window.addEventListener('resize', onResize);

  if (document.readyState !== 'complete') {
    window.addEventListener('load', () => ready && setup(), { once: true });
  }

  const mm = gsap.matchMedia();
  mm.add({ reduce: '(prefers-reduced-motion: reduce)' }, (ctx) => {
    reducedMotion = !!ctx.conditions?.reduce;
    if (ready) requestAnimationFrame(setup);
  });

  setup();
  ready = true;
  document.fonts?.ready.then(setup);

  return {
    detach,
    attach,
    refresh: setup,
    kill() {
      window.removeEventListener('resize', onResize);
      clearTimeout(resizeTimer);
      mm.revert();
      trigger?.kill();
      tl?.kill();
      gsap.set([...shifters, cta, blobMain, blobCta, lensMain, lensCta], { clearProps: 'all' });
      header.classList.remove('is-detached', 'has-liquid');
    },
  };
}
