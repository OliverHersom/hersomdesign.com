/**
 * CTA (components/Cta.astro): the card burst behind the call to action.
 *
 * three.js and the scene load only once the section is within a screen of
 * the viewport (a separate chunk, so the rest of the page never waits on it),
 * and the scene only animates while the section is on screen. The heading
 * and buttons rise in on their own once the portal has closed, and the page
 * glides on to them if scrolling stops on the way there (LAND).
 */
import { gsap, ScrollTrigger, getLenis, prefersReducedMotion } from './motion';
import { CLOSE_START, HOLD, PORTAL_START, portalProgress, portalScrollAt } from './portal';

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
 *  - the heading and buttons rise in over them, white on the dark page: set
 *    off by the scroll, but in their own time;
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
  heading: -0.12, // passing this sets off the heading's rise (and, going up, its way out)
  rise: 48, // from this many px lower
  duration: 1.1,
  stagger: 0.12, // line one, line two, then the buttons
  out: 2.2, // the way out's pace (1: as fast as the way in)
  // the ink turns white over this part of the portal's closing (0 → 1)
  ink: [0.45, 0.85],
  dark: [22, 22, 26],
  light: [255, 255, 255],
};

/** The way from the portal to the heading is never left half done: once
 *  scrolling stops between the portal starting to close and the heading
 *  standing over the cards, the page glides on to the heading (or, if the last
 *  scroll was upwards, back to where the portal is still open). */
const LAND = {
  at: 0.6, // where it lands, in screens after the portal has closed
  near: 0.35, // scrolled up by less than this from there: it returns to the heading
  wait: 120, // ms without scrolling before it glides
  crawl: 6, // px per frame; slower than this counts as stopped
  duration: 2.4, // seconds for the whole way; shorter ones take their share
  min: 1.1,
  slip: 0.12, // screens into the closing before it glides on: less is a slip, and stays
  margin: 0.02, // screens; this close to the heading counts as there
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

  // the heading's own entrance
  gsap.set(items, { opacity: 0, y: reduced ? 0 : ARRIVE.rise });
  const rise = gsap.to(items, {
    opacity: (i: number) => base[i],
    y: 0,
    duration: reduced ? 0.01 : ARRIVE.duration,
    ease: 'hd.out',
    stagger: reduced ? 0 : ARRIVE.stagger,
    paused: true,
  });
  let shown: boolean | null = null;
  const show = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    items.forEach((el) => (el.inert = !on)); // the buttons only work while they are there
    if (on) rise.timeScale(1).play();
    else rise.timeScale(ARRIVE.out).reverse();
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
    show(s >= ARRIVE.heading);
  };

  // the portal has closed once its bottom reaches the bottom of the screen
  const since = () =>
    portal ? (innerHeight - portal.getBoundingClientRect().bottom) / innerHeight : -root.getBoundingClientRect().top / innerHeight;
  const track = () => place(since());
  ScrollTrigger.create({ trigger: root, start: 'top bottom', end: 'bottom bottom', onUpdate: track, onRefresh: track });
  track();

  // the ink follows the portal closing
  ink(0);
  if (portal) {
    const follow = (st: ScrollTrigger) =>
      ink(smooth(ARRIVE.ink[0], ARRIVE.ink[1], (portalProgress(st) - CLOSE_START) / (1 - CLOSE_START)));
    const st = ScrollTrigger.create({ trigger: portal, start: PORTAL_START, end: 'bottom bottom', onUpdate: follow, onRefresh: follow });
    if (!reduced) initLanding(st, since);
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

/** Glide the rest of the way once scrolling stops between portal and heading (LAND). */
function initLanding(portal: ScrollTrigger, since: () => number) {
  let idle = 0;
  let down = true;
  let held = false; // a finger on the screen, or the scrollbar being dragged
  let gliding = false;
  let last = window.scrollY;

  const settle = () => {
    const lenis = getLenis();
    if (!lenis || held || gliding || lenis.isStopped) return;
    const y = window.scrollY;
    const px = window.innerHeight;
    const open = portalScrollAt(portal, CLOSE_START) + HOLD * px; // where the way out starts to grow
    const land = y + (LAND.at - since()) * px;
    if (y <= open + LAND.slip * px || y >= land - LAND.margin * px) return;
    const to = down || land - y < LAND.near * px ? land : open;
    const share = Math.abs(to - y) / (land - open);
    gliding = true;
    lenis.scrollTo(to, {
      duration: Math.max(LAND.min, LAND.duration * share),
      easing: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
      onComplete: () => (gliding = false),
    });
  };
  const wait = () => {
    window.clearTimeout(idle);
    idle = window.setTimeout(settle, LAND.wait);
  };

  window.addEventListener(
    'scroll',
    () => {
      const y = window.scrollY;
      const moved = Math.abs(y - last);
      if (moved) down = y > last;
      last = y;
      // the last slow pixels of a scroll fading out count as stopped already
      if (!gliding && moved > LAND.crawl) wait();
    },
    { passive: true },
  );

  // the reader can take over at any time
  const take = () => {
    gliding = false;
    wait();
  };
  const hold = () => {
    held = true;
    take();
  };
  const release = () => {
    held = false;
    wait();
  };
  const passive = { passive: true };
  window.addEventListener('wheel', take, passive);
  window.addEventListener('keydown', take);
  window.addEventListener('touchstart', hold, passive);
  window.addEventListener('touchend', release, passive);
  window.addEventListener('touchcancel', release, passive);
  window.addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && hold());
  window.addEventListener('pointerup', (e) => e.pointerType === 'mouse' && release());
}
