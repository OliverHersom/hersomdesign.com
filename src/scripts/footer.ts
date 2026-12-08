import { gsap, ScrollTrigger, prefersReducedMotion } from './motion';
import { createGlass, type SMEAR } from './glass';

const MAX_DPR = 2;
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
  start: 'top 92%', // as the wordmark's box comes up into the screen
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

/**
 * The footer's headline is the real one. On wide screens, while the CTA
 * section is in view, each of its lines is shifted onto the CTA's invisible
 * placeholder line, so it reads as the CTA's centred headline. From the CTA
 * filling the screen to the footer filling it, the shift scrubs to zero and
 * the headline glides into the footer's top left.
 *
 * Narrow screens and reduced motion: both headlines simply stay where they are.
 */
function initHeadlineTravel() {
  const slot = document.querySelector<HTMLElement>('[data-cta-title-slot]');
  const cta = slot?.closest<HTMLElement>('[data-cta]');
  const footer = document.querySelector<HTMLElement>('[data-footer-glow]');
  const lines = Array.from(document.querySelectorAll<HTMLElement>('[data-footer-line]'));
  const slots = slot ? Array.from(slot.querySelectorAll<HTMLElement>('[data-cta-line]')) : [];
  if (!slot || !cta || !footer || !lines.length || lines.length !== slots.length) return;

  gsap.matchMedia().add('(min-width: 861px) and (prefers-reduced-motion: no-preference)', () => {
    slot.classList.add('is-traveling');

    let geo = { start: 0, end: 1, d: lines.map(() => ({ x: 0, y: 0 })) };
    const measure = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      geo = {
        // the CTA fills the screen -> the footer fills it
        start: docRect(cta).top,
        end: Math.min(docRect(footer).top, max),
        d: lines.map((l, i) => {
          const from = docRect(slots[i]);
          const to = docRect(l);
          return { x: from.left - to.left, y: from.top - to.top };
        }),
      };
    };
    measure();
    ScrollTrigger.addEventListener('refreshInit', measure);

    lines.forEach((line, i) => {
      gsap.fromTo(
        line,
        { x: () => geo.d[i].x, y: () => geo.d[i].y },
        {
          x: 0,
          y: 0,
          ease: 'none',
          scrollTrigger: {
            start: () => geo.start,
            end: () => Math.max(geo.start + 1, geo.end),
            scrub: true,
            invalidateOnRefresh: true,
          },
        },
      );
    });

    // it rises in with the CTA, as the placeholder used to
    const reveal = gsap.from(lines.map((l) => l.firstElementChild), {
      y: 36,
      opacity: 0,
      duration: 1.2,
      ease: 'hd.out',
      stagger: 0.12,
      scrollTrigger: { trigger: cta, start: 'top 60%', once: true },
    });

    return () => {
      slot.classList.remove('is-traveling');
      ScrollTrigger.removeEventListener('refreshInit', measure);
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
    smear: host,
    tune: NO_RIM,
    smearTune: WORDMARK_SMEAR,
  });
}
