/**
 * The bottom nav (Navbar.astro): a glass pill with Menu and Contact. Menu
 * grows the pill upward into a card with the links; the bar stays at its
 * foot, the icon crosses into an X and "Menu" rolls over to "Close", the
 * page behind dims, and the links rise in one after another. Esc, the
 * dimmed page or Close shrink it back.
 *
 * Glass: the shape is one pane of the liquid-glass lens (nav-glass.ts, as a
 * backdrop-filter; Chromium only, a frosted blur elsewhere). Its filter has
 * two lens shapes, built at the pill's size and at the card's, and blends
 * from one to the other as the shape grows, laid over the size between.
 */
import { gsap, getLenis, prefersReducedMotion } from './motion';
import { onPortalCover } from './portal';
import {
  fitGlassShapes,
  glassFilterMarkup,
  mixGlass,
  stretchGlassMaps,
  supportsNavGlass,
  type GlassParams,
} from './nav-glass';

/** the open card: its width at most, and its distance from the screen's sides */
const CARD_MAX_W = 400;
const CARD_SIDE = 16;
const OPEN = 0.8; // s

/** The two lenses the glass blends between: the closed pill's and the open
 *  card's (whose corners come from --nav-radius-open). The card frosts what
 *  is behind it (blur, px); the page itself is only dimmed. */
const NAV_LENS: { pill: GlassParams; card: GlassParams } = {
  // tuned with a slider panel, 14 Dec 2026
  pill: { bevel: 0.235, bevelMin: 12, bevelMax: 25.5, depth: 2.05, dispersion: 0.31, soft: 0.7, blur: 4.4 },
  card: { bevel: 0.2, bevelMin: 18.5, bevelMax: 40, depth: 1.12, dispersion: 0.3, soft: 1, blur: 4.9 },
};
const SVG_NS = 'http://www.w3.org/2000/svg';

type Geo = { wA: number; hA: number; rA: number; wB: number; hB: number; rB: number };

export function initNav(header: HTMLElement) {
  const shell = header.querySelector<HTMLElement>('[data-nav-shell]');
  const bar = header.querySelector<HTMLElement>('[data-nav-bar]');
  const panel = header.querySelector<HTMLElement>('[data-nav-panel]');
  const toggle = header.querySelector<HTMLButtonElement>('[data-nav-toggle]');
  const scrim = header.querySelector<HTMLElement>('[data-nav-scrim]');
  const label = header.querySelector<HTMLElement>('[data-nav-label]');
  const icon = header.querySelector<HTMLElement>('.nav_menu_icon');
  const items = Array.from(header.querySelectorAll<HTMLElement>('[data-nav-item]'));
  if (!shell || !bar || !panel || !toggle || !scrim || !label || !icon) return;
  const [menuWord, closeWord] = Array.from(label.children) as HTMLElement[];

  const reduced = prefersReducedMotion();
  const liquid = supportsNavGlass() && !reduced;
  let filter: SVGFilterElement | null = null;
  if (liquid) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    svg.innerHTML = glassFilterMarkup('nav-lens');
    header.append(svg);
    filter = svg.querySelector('filter');
    header.style.setProperty('--nav-lens', 'url(#nav-lens)');
    header.classList.add('has-liquid');
    // phones: over the portal's moving world the lens takes more than the world
    // itself does; the plain frost (as on an iPhone) costs next to nothing
    if (matchMedia('(pointer: coarse)').matches) onPortalCover((on) => header.classList.toggle('has-liquid', !on));
  }

  // the pill's lens and the card's (with the card's corners)
  let lensA: GlassParams = NAV_LENS.pill;
  let lensB: GlassParams = NAV_LENS.card;
  let geo: Geo;
  const s = { t: 0 };
  let isOpen = false;

  function measure(): Geo {
    const wA = bar!.offsetWidth;
    const hA = bar!.offsetHeight;
    const wB = Math.max(wA, Math.min(CARD_MAX_W, window.innerWidth - CARD_SIDE * 2));
    panel!.style.width = `${wB}px`;
    const rB = parseFloat(getComputedStyle(header).getPropertyValue('--nav-radius-open')) || 28;
    return { wA, hA, rA: hA / 2, wB, hB: panel!.offsetHeight + hA, rB };
  }

  function render() {
    const { t } = s;
    const w = geo.wA + (geo.wB - geo.wA) * t;
    const h = geo.hA + (geo.hB - geo.hA) * t;
    shell!.style.width = `${w}px`;
    shell!.style.height = `${h}px`;
    shell!.style.borderRadius = `${geo.rA + (geo.rB - geo.rA) * t}px`;
    if (filter) {
      stretchGlassMaps(filter, w, h);
      mixGlass(filter, t, lensA, lensB, h);
    }
  }

  function fit() {
    geo = measure();
    if (filter) {
      lensA = { ...NAV_LENS.pill };
      lensB = { ...NAV_LENS.card, radius: geo.rB };
      fitGlassShapes(filter, { w: geo.wA, h: geo.hA, P: lensA }, { w: geo.wB, h: geo.hB, P: lensB });
    }
    render();
  }

  // ---- the open / close timeline (played forward and back) ----
  gsap.set(closeWord, { y: 0, yPercent: 110 });
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'hd.inOut' } });
  tl.to(s, { t: 1, duration: OPEN, onUpdate: render }, 0)
    .to(scrim, { autoAlpha: 1, duration: OPEN * 0.6, ease: 'power1.out' }, 0)
    .to(icon, { '--x': 1, duration: OPEN * 0.6 }, 0)
    .to(menuWord, { yPercent: -110, duration: OPEN * 0.6 }, 0)
    .to(closeWord, { yPercent: 0, duration: OPEN * 0.6 }, 0)
    .from(items, { y: 24, autoAlpha: 0, duration: 0.6, ease: 'hd.out', stagger: 0.05 }, OPEN * 0.4);

  function lockScroll(on: boolean) {
    const lenis = getLenis();
    if (lenis) {
      if (on) lenis.stop();
      else lenis.start();
    } else document.documentElement.style.overflow = on ? 'hidden' : '';
  }

  function open(byKeyboard = false) {
    if (isOpen) return;
    isOpen = true;
    header.classList.add('is-open');
    toggle!.setAttribute('aria-expanded', 'true');
    panel!.inert = false;
    lockScroll(true);
    if (reduced) tl.progress(1);
    else tl.timeScale(1).play();
    // from the keyboard: on into the links once they show, so Tab goes on there
    if (byKeyboard)
      window.setTimeout(
        () => isOpen && panel!.querySelector<HTMLElement>('a')?.focus({ preventScroll: true }),
        reduced ? 0 : OPEN * 400 + 80,
      );
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    header.classList.remove('is-open');
    toggle!.setAttribute('aria-expanded', 'false');
    if (panel!.contains(document.activeElement)) toggle!.focus({ preventScroll: true });
    panel!.inert = true;
    lockScroll(false);
    if (reduced) tl.progress(0);
    else tl.timeScale(1.25).reverse(); // a touch quicker on the way back
  }

  // a click with no pointer (detail 0) came from Enter or Space
  toggle.addEventListener('click', (e) => (isOpen ? close() : open(e.detail === 0)));
  scrim.addEventListener('click', close);
  panel.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('a')) close();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) close();
  });

  initWordHover(header, reduced);

  // sizes follow the screen and the fonts
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === lastW) return; // the mobile URL bar
    lastW = window.innerWidth;
    fit();
  });
  fit();
  document.fonts?.ready.then(fit);
}

/* Hovering the logo in the menu card: the hersom letters rise in one by one,
   then a white → purple → blue wave runs over them (the intro heading's
   colours), leaving them white. The gradient spans twice the word (1360
   units) with the wave at its middle; moving x1/x2 slides the wave across. */
const WORD_W = 1360;
const WAVE_FROM = -WORD_W - 260; // the wave just left of the word
const WAVE_TO = 260 - WORD_W * 0.02; // and past its right end

function initWordHover(header: HTMLElement, reduced: boolean) {
  const home = header.querySelector<HTMLElement>('.nav_home');
  const letters = header.querySelectorAll<SVGPathElement>('[data-nav-word] [data-letter]');
  const wave = header.querySelector<SVGLinearGradientElement>('#nav-word-wave');
  if (!home || !letters.length || !wave) return;

  const pos = { x: WAVE_FROM };
  const setWave = () => {
    wave.setAttribute('x1', String(pos.x));
    wave.setAttribute('x2', String(pos.x + WORD_W * 2));
  };

  if (reduced) {
    pos.x = WAVE_TO;
    setWave();
    return;
  }

  gsap.set(letters, { yPercent: 70, autoAlpha: 0 });
  setWave();

  const tl = gsap
    .timeline({ paused: true })
    .to(letters, { yPercent: 0, autoAlpha: 1, duration: 0.45, ease: 'power3.out', stagger: 0.045 }, 0.08)
    .fromTo(pos, { x: WAVE_FROM }, { x: WAVE_TO, duration: 1.1, ease: 'power2.inOut', onUpdate: setWave }, 0.12);

  const show = () => tl.timeScale(1).play(0);
  const hide = () => tl.timeScale(2.4).reverse();
  home.addEventListener('mouseenter', show);
  home.addEventListener('mouseleave', hide);
  home.addEventListener('focus', () => home.matches(':focus-visible') && show());
  home.addEventListener('blur', hide);
}
