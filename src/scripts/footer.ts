import { gsap, ScrollTrigger, prefersReducedMotion } from './motion';
import { createGlass, type SMEAR } from './glass';

const MAX_DPR = 2;
/** the page colour (--color-ink, #070707), 0-1 rgb */
const INK: [number, number, number] = [7 / 255, 7 / 255, 7 / 255];
const VIEW_W = 1360; // the wordmark's viewBox width

/** the project images' smear without their glass: no rim, no bend, no lip light */
const NO_RIM = { bevel: 0, bevelMin: 1, bevelMax: 1, depth: 0, specular: 0, maxDpr: MAX_DPR };

/** the wordmark's smear: wider and gentler than the project images', lingers longer */
const WORDMARK_SMEAR: Partial<typeof SMEAR> = {
  radius: 0.75, // a wide, shallow dent (was 0.51)
  force: 3,
  warp: 0.01,
  aberration: 0.15,
  relax: 0.95, // eases out more slowly (was 0.935)
  falloffCap: 5, // a softer peak at the cursor, so the wider reach doesn't dig in (was 8)
  velLerp: 0.3, // the pointer's speed is smoothed more: no jolts from uneven moves (was 0.74)
  // stops pushing soon after the mouse does: with the slower easing out, a
  // longer glide piles up on the spot where it stopped (was 0.85)
  velIdle: 0.78,
  // a fine warp grid (the projects' 64 leaves ~20px cells across this width,
  // which kink the letter edges) and moves stamped along their path
  grid: 200,
  trail: true,
};

/** the letters' way in: from below the screen's edge, the middle ones first */
const RISE = {
  from: 300, // viewBox units below their place: the wordmark is 290 tall, so fully out of view
  duration: 1.3,
  each: 0.09,
  ease: 'hd.out',
  start: 'top 92%', // as the wordmark's box comes up into the screen; the footer glow (scene-backdrop.ts) uses it too
};

/** everything the footer runs: wordmark and the CTA headline's travel */
export function initFooter() {
  initWordmark();
  initHeadlineTravel();
}

/* ---------- the CTA headline travels into the footer ---------- */

/** layout position in the document; offset* ignore transforms, so the
 *  animated state is never measured */
function docRect(el: HTMLElement) {
  let top = 0;
  let left = 0;
  let node: HTMLElement | null = el;
  while (node) {
    top += node.offsetTop;
    left += node.offsetLeft;
    node = node.offsetParent as HTMLElement | null;
  }
  return { top, left };
}

/** the move from the CTA's centre to the footer's top left */
const TRAVEL = {
  down: '95%', // scrolling down: goes once the footer's top edge is this far up the screen
  up: '65%', // scrolling up: comes back once the block's bottom edge sinks this far down the screen
  back: 0.75, // the way back's pace (1: as fast as the way down)
  // scrolling up fast, the way back is sped up (up to this many times its
  // pace) so it lands before the CTA's pinned heading takes over again
  maxSpeedUp: 3,
  duration: 1.3,
  stagger: 0.08, // line one, line two, then the buttons
  ease: 'hd.soft', // gentle both ways: a strong in-out snapped into place on the way back
};

/**
 * The footer's headline and buttons are the real ones. On wide screens each
 * headline line and the button row are shifted onto the CTA's invisible
 * placeholders, so they read as the CTA's centred content and scroll with
 * the page like it. Once the footer scrolls into view they move, on their
 * own time rather than with the scroll, to the footer's top left; scrolling
 * back up past that point sends them back to the centre.
 *
 * Narrow screens and reduced motion: both copies simply stay where they are.
 */
function initHeadlineTravel() {
  const titleSlot = document.querySelector<HTMLElement>('[data-cta-title-slot]');
  const actionsSlot = document.querySelector<HTMLElement>('[data-cta-actions-slot]');
  const footer = document.querySelector<HTMLElement>('[data-footer-glow]');
  const actions = document.querySelector<HTMLElement>('[data-footer-actions]');
  const hero = document.querySelector<HTMLElement>('[data-footer-hero]');
  const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-footer-line]'));
  const lineSlots = titleSlot ? Array.from(titleSlot.querySelectorAll<HTMLElement>('[data-cta-line]')) : [];
  const cta = titleSlot?.closest<HTMLElement>('[data-cta]');
  if (!titleSlot || !actionsSlot || !cta || !footer || !actions || !hero) return;
  if (!lines.length || lines.length !== lineSlots.length) return;

  const movers = [...lines, actions];
  const slots = [...lineSlots, actionsSlot];

  gsap.matchMedia().add('(min-width: 861px) and (prefers-reduced-motion: no-preference)', () => {
    titleSlot.classList.add('is-traveling');
    actionsSlot.classList.add('is-traveling');

    // offset from each footer item to its CTA placeholder, in page space, so
    // it holds however far the page is scrolled
    const build = () => {
      const d = movers.map((el, i) => {
        const from = docRect(slots[i]);
        const to = docRect(el);
        return { x: from.left - to.left, y: from.top - to.top };
      });
      return gsap.fromTo(
        movers,
        { x: (i: number) => d[i].x, y: (i: number) => d[i].y },
        { x: 0, y: 0, duration: TRAVEL.duration, ease: TRAVEL.ease, stagger: TRAVEL.stagger, paused: true },
      );
    };
    let tween = build();

    let inFooter = false;
    const toFooter = () => {
      if (inFooter) return;
      inFooter = true;
      tween.play();
    };
    // the pinned heading takes over again once the footer's top edge sinks
    // to the bottom of the screen: the way back must be over by then
    // (checked every frame on the way back, as a flick speeds up). In GSAP
    // the sign of timeScale is the direction: the way back runs at -speed.
    let speedTrigger: ScrollTrigger | null = null;
    const pace = () => {
      if (inFooter || !tween.isActive()) {
        gsap.ticker.remove(pace);
        return;
      }
      const room = window.innerHeight - footer.getBoundingClientRect().top; // px left to scroll
      if (room <= 0) {
        tween.progress(0); // too late: it is hidden by now anyway
        return;
      }
      const speed = Math.abs(speedTrigger?.getVelocity() ?? 0); // px per second
      const needs = tween.totalTime(); // seconds of the way back left
      const has = speed > 0 ? room / speed : Infinity;
      const k = Math.min(TRAVEL.back * TRAVEL.maxSpeedUp, Math.max(Math.abs(tween.timeScale()), (needs / has) * 1.2));
      tween.timeScale(-k);
    };
    const toCta = () => {
      if (!inFooter) return;
      inFooter = false;
      tween.timeScale(-TRAVEL.back); // backwards, at its own pace
      tween.paused(false);
      gsap.ticker.add(pace);
    };
    const toFooterAgain = () => {
      gsap.ticker.remove(pace);
      tween.timeScale(1);
      toFooter();
    };
    // down: goes as the footer's top edge comes up past TRAVEL.down
    const down = ScrollTrigger.create({
      trigger: footer,
      start: `top ${TRAVEL.down}`,
      onEnter: toFooterAgain,
      onLeaveBack: toCta,
    });
    // up: comes back as soon as the bottom of the headline-and-buttons block
    // (its box in the footer, which never moves) sinks to TRAVEL.up, well
    // before it could scroll out of view; passing that point on the
    // way down again also sends it to the footer
    const up = ScrollTrigger.create({
      trigger: hero,
      start: `bottom ${TRAVEL.up}`,
      onEnter: toFooterAgain,
      onLeaveBack: toCta,
    });

    speedTrigger = up;

    // on resize: measure again and settle on the side of the trigger it was on
    const remeasure = () => {
      tween.revert();
      tween = build();
      if (inFooter) tween.progress(1);
    };
    ScrollTrigger.addEventListener('refreshInit', remeasure);

    // they rise in with the CTA, as the placeholders would
    const reveal = gsap.from([...lines.map((l) => l.firstElementChild), ...Array.from(actions.children)], {
      y: 36,
      opacity: 0,
      duration: 1.2,
      ease: 'hd.out',
      stagger: 0.12,
      scrollTrigger: { trigger: cta.querySelector('[data-cta-content]') ?? cta, start: 'top 60%', once: true },
    });

    return () => {
      titleSlot.classList.remove('is-traveling');
      actionsSlot.classList.remove('is-traveling');
      ScrollTrigger.removeEventListener('refreshInit', remeasure);
      gsap.ticker.remove(pace);
      down.kill();
      up.kill();
      tween.revert();
      reveal.revert();
    };
  });
}

/**
 * The big footer wordmark (src/assets/icons/wordmark-letters.svg: one path
 * per letter, split from Figma's single path).
 *
 * 1. Rise: the letters come up from below the bottom edge, staggered from the
 *    centre outward; they sink back if the page scrolls up past the footer.
 * 2. Smear: it reacts to the pointer like the project images (glass.ts, fine
 *    pointers only). The letters are painted into a 2D canvas at their size
 *    on screen and live positions, which the smear refracts; painted again
 *    whenever a letter moved or the wordmark changed size.
 */
function initWordmark() {
  const host = document.querySelector<HTMLElement>('[data-footer-mark]');
  const mark = host?.querySelector<SVGSVGElement>('svg');
  if (!host || !mark) return;
  const letters = Array.from(mark.querySelectorAll<SVGPathElement>('[data-letter]'));
  if (!letters.length) return;

  if (!prefersReducedMotion()) initRise(host, letters);
  if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) initSmear(host, mark, letters);
}

function initRise(host: HTMLElement, letters: SVGPathElement[]) {
  gsap.set(letters, { y: RISE.from });
  const tween = gsap.to(letters, {
    y: 0,
    duration: RISE.duration,
    ease: RISE.ease,
    stagger: { each: RISE.each, from: 'center' },
    paused: true,
  });
  ScrollTrigger.create({
    trigger: host,
    start: RISE.start,
    onEnter: () => tween.play(),
    onLeaveBack: () => tween.reverse(),
  });
}

function initSmear(host: HTMLElement, mark: SVGSVGElement, letters: SVGPathElement[]) {
  const src = document.createElement('canvas');
  const ctx = src.getContext('2d');
  if (!ctx) return;
  const shapes = letters.map((p) => ({ el: p, path: new Path2D(p.getAttribute('d') ?? ''), fill: p.getAttribute('fill') ?? '#fff' }));
  let version = 0;
  let sig = '';

  const paint = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const r = mark.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    const ys = shapes.map((s) => Number(gsap.getProperty(s.el, 'y')) || 0);
    const next = `${w}x${h}|${ys.map((y) => y.toFixed(2)).join(',')}`;
    if (next === sig) return;
    sig = next;
    if (src.width !== w || src.height !== h) {
      src.width = w;
      src.height = h;
    }
    const k = w / VIEW_W;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    shapes.forEach((s, i) => {
      ctx.setTransform(k, 0, 0, k, 0, ys[i] * k);
      ctx.fillStyle = s.fill;
      ctx.fill(s.path);
    });
    version++;
  };

  paint();
  createGlass({
    host,
    mount: (c) => host.append(c),
    source: () => (paint(), src),
    version: () => version,
    box: () => mark as unknown as HTMLElement,
    transparent: true,
    // the page's colour with the letters cut out of it: the backdrop's
    // gradient shows only through the wordmark (Footer.astro)
    cutout: INK,
    smear: host,
    tune: NO_RIM,
    smearTune: WORDMARK_SMEAR,
  });
}
