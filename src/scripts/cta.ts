/**
 * CTA (components/Cta.astro): the card burst behind the call to action.
 *
 * three.js and the scene load only once the section is within a screen of
 * the viewport (a separate chunk, so the rest of the page never waits on it),
 * and the scene only animates while the section is on screen. The heading
 * and buttons rise in as the section arrives.
 */
import { gsap, ScrollTrigger, getLenis, prefersReducedMotion } from './motion';
import { CLOSE_START, PORTAL_START, portalProgress } from './portal';

type Burst = {
  play(): void;
  pause(): void;
  destroy(): void;
  set?(key: string, value: number): void;
  spin?(radiansPerSecond: number): void;
};

/** Scrolling turns the spiral: down spins it faster its own way, up slows
 *  it or, scrolling fast, turns it back. gain: radians per second for each
 *  pixel per frame the page moves; max: the most it adds either way; ease:
 *  how quickly it follows the scroll and settles back when it stops (share
 *  per frame). */
const SCROLL_SPIN = { gain: 0.03, max: 1.8, ease: 0.06 };

/** The scene has no background of its own: the page (and the fixed scene
 *  behind it) shows through. Figma's 40% black shade is applied to the cards
 *  only (dim), and its fade from the top is a mask on the scene (Cta.astro). */
const SCENE = { transparent: true, dim: 0.6, background: '#070707' };

/** Which scene runs: 'spiral' (cards recede down a turning tunnel,
 *  spiral.js) or 'burst' (cards fly out of a ring, burst.js).
 *  `?cta=burst` / `?cta=spiral` in the URL overrides it, for comparing. */
const VARIANT: 'spiral' | 'burst' = 'spiral';

const variant = () => {
  const q = new URLSearchParams(location.search).get('cta');
  return q === 'burst' || q === 'spiral' ? q : VARIANT;
};

export function initCta(root: HTMLElement) {
  const host = root.querySelector<HTMLElement>('[data-cta-scene]');
  const shots: string[] = JSON.parse(root.dataset.ctaShots || '[]');
  initReveal(root);
  const arrival = initArrival(root);
  if (!host || !shots.length) return;

  let burst: Burst | null = null;
  let loading = false;
  let onScreen = false;

  const start = async () => {
    if (burst || loading) return;
    loading = true;
    try {
      if (variant() === 'spiral') {
        const { createSpiral } = await import('./spiral.js');
        // the spiral keeps its own tuned brightness (SPIRAL_DEFAULTS.dim)
        const scene = { transparent: SCENE.transparent, background: SCENE.background };
        burst = createSpiral(host, { images: shots, ...scene }) as Burst;
      } else {
        const { createBurst } = await import('./burst.js');
        burst = createBurst(host, { images: shots, ...SCENE }) as Burst;
      }
      host.dataset.variant = variant();
      arrival.attach(burst);
      if (!onScreen) burst.pause();
      requestAnimationFrame(() => host.classList.add('is-live'));
    } catch {
      // no WebGL: the poster stays
    }
  };

  // load a screen ahead, so it is running by the time it is seen
  new IntersectionObserver(
    ([e]) => {
      if (e.isIntersecting) start();
    },
    { rootMargin: '100% 0px' },
  ).observe(root);

  // the page's scroll turns it, easing in and out
  let spinV = 0;
  const followScroll = () => {
    const v = getLenis()?.velocity ?? 0;
    const to = Math.max(-SCROLL_SPIN.max, Math.min(SCROLL_SPIN.max, v * SCROLL_SPIN.gain));
    spinV += (to - spinV) * SCROLL_SPIN.ease;
    if (Math.abs(spinV) < 1e-4 && to === 0) spinV = 0;
    burst?.spin?.(spinV);
  };

  // animate only while visible
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    if (!prefersReducedMotion()) {
      if (onScreen) gsap.ticker.add(followScroll);
      else gsap.ticker.remove(followScroll);
    }
    if (!burst) return;
    if (onScreen) burst.play();
    else burst.pause();
  }).observe(root);
}

/**
 * The section starts over the end of the portal section (Cta.astro), but its
 * cards and heading wait until the portal has closed: none of it shows in
 * the portal's light world. Then, with scroll:
 *  - the cards swirl up out of the tunnel's depths into place (spiral.js
 *    `enter`), fading in at first;
 *  - the heading and buttons rise in over them, white on the dark page;
 *  - once the real heading has scrolled into the same place, it takes over.
 * Distances are in screen heights of scrolling after the portal has fully
 * closed (before it, negative): the cards start while the portal's way out
 * still grows, blurred and small, and come into focus as it fills the screen.
 */
const ARRIVE = {
  // the portal's way out takes about 1.1 screens (CLOSE_EXTRA), so from about
  // -1.1 the cards already show through the growing hole
  fade: [-1.05, -0.6], // the cards fade in
  enter: [-1.1, 0.5], // ...and swirl into place
  focus: [-1.05, 0.05], // ...coming into focus: blurred and smaller at first
  blur: 18, // px of blur at the start
  scale: 0.72, // size at the start
  heading: [0.02, 0.3], // the heading rises in (each line a little later)
  rise: 40, // from this many px lower
  stagger: 0.08,
  // the ink turns white over this part of the portal's closing (0 → 1)
  ink: [0.45, 0.85],
  dark: [22, 22, 26],
  light: [255, 255, 255],
};

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function initArrival(root: HTMLElement) {
  const bg = root.querySelector<HTMLElement>('.cta_bg');
  const scene = root.querySelector<HTMLElement>('[data-cta-scene]');
  const early = root.querySelector<HTMLElement>('[data-cta-early]');
  const hold = root.querySelector<HTMLElement>('.cta_hold');
  const portal = document.querySelector<HTMLElement>('[data-portal]');
  const items = early ? Array.from(early.querySelectorAll<HTMLElement>('[data-cta-early-item]')) : [];
  // each item's own opacity (the second line is dimmed), faded in on top
  const base = items.map((el) => parseFloat(getComputedStyle(el).opacity) || 1);
  const reduced = prefersReducedMotion();
  let burst: Burst | null = null;
  let enter = 1;

  // where the early heading's ink is, dark → white
  const ink = (k: number) => {
    if (!early) return;
    const c = ARRIVE.dark.map((d, i) => Math.round(d + (ARRIVE.light[i] - d) * k));
    early.style.color = `rgb(${c.join(',')})`;
  };

  // s: screens scrolled since the portal closed
  const place = (s: number) => {
    if (bg) bg.style.opacity = String(smooth(ARRIVE.fade[0], ARRIVE.fade[1], s));
    enter = reduced ? 1 : smooth(ARRIVE.enter[0], ARRIVE.enter[1], s);
    burst?.set?.('enter', enter);
    if (scene && !reduced) {
      const f = smooth(ARRIVE.focus[0], ARRIVE.focus[1], s);
      scene.style.filter = f < 1 ? `blur(${((1 - f) * ARRIVE.blur).toFixed(2)}px)` : '';
      scene.style.transform = f < 1 ? `scale(${(ARRIVE.scale + (1 - ARRIVE.scale) * f).toFixed(4)})` : '';
    }
    items.forEach((el, i) => {
      const a = ARRIVE.heading[0] + i * ARRIVE.stagger;
      const k = reduced ? (s > a ? 1 : 0) : smooth(a, a + ARRIVE.heading[1] - ARRIVE.heading[0], s);
      el.style.opacity = String(k * base[i]);
      // the buttons only work once they are mostly there
      el.inert = k < 0.6;
      el.style.transform = k < 1 ? `translate3d(0, ${((1 - k) * ARRIVE.rise).toFixed(1)}px, 0)` : '';
    });
  };

  // the portal has closed once its bottom reaches the bottom of the screen
  const track = () =>
    place(portal ? (innerHeight - portal.getBoundingClientRect().bottom) / innerHeight : -root.getBoundingClientRect().top / innerHeight);
  ScrollTrigger.create({ trigger: root, start: 'top bottom', end: 'bottom bottom', onUpdate: track, onRefresh: track });
  track();

  // the ink follows the portal closing
  ink(0);
  if (portal) {
    const follow = (st: ScrollTrigger) =>
      ink(smooth(ARRIVE.ink[0], ARRIVE.ink[1], (portalProgress(st) - CLOSE_START) / (1 - CLOSE_START)));
    ScrollTrigger.create({ trigger: portal, start: PORTAL_START, end: 'bottom bottom', onUpdate: follow, onRefresh: follow });
  } else {
    ink(1);
  }

  // until the real heading reaches the middle, the early one stands in
  const html = document.documentElement;
  html.classList.add('cta-early');
  if (hold) {
    ScrollTrigger.create({
      trigger: hold,
      start: 'top top',
      onEnter: () => html.classList.remove('cta-early'),
      onLeaveBack: () => html.classList.add('cta-early'),
      onRefresh: (st) => html.classList.toggle('cta-early', st.progress <= 0 && !st.isActive),
    });
  }

  return {
    attach(b: Burst) {
      burst = b;
      b.set?.('enter', enter);
    },
  };
}

function initReveal(root: HTMLElement) {
  if (prefersReducedMotion()) return;
  const items = root.querySelectorAll('[data-cta-reveal]');
  gsap.from(items, {
    y: 36,
    opacity: 0,
    duration: 1.2,
    ease: 'hd.out',
    stagger: 0.12,
    scrollTrigger: { trigger: root.querySelector('[data-cta-content]') ?? root, start: 'top 60%', once: true },
  });
}
