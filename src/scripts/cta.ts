/**
 * CTA (components/Cta.astro): the card burst behind the call to action.
 *
 * three.js and the scene load only once the section is within a screen of
 * the viewport (a separate chunk, so the rest of the page never waits on it),
 * and the scene only animates while the section is on screen. The heading
 * and buttons rise in on their own once the portal's scene has gone, and the page
 * glides on to them if scrolling stops on the way there (LAND).
 */
import { gsap, ScrollTrigger, getLenis, prefersReducedMotion } from './motion';
import { CLOSE_START, HOLD, PORTAL_START, exitShift, onPortalCover, portalProgress, portalScrollAt } from './portal';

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
  let covered = false; // hidden behind the portal's world
  const run = () => {
    if (onScreen && !covered) burst?.play();
    else burst?.pause();
  };
  onPortalCover((on) => {
    covered = on;
    run();
  });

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
      run();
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
    run();
  }).observe(root);
}

/**
 * The section starts over the end of the portal section (Cta.astro). As the
 * portal's scene shifts up and away (exitShift in portal.ts), the cards' layer
 * rises with its lower edge from below the screen, never showing over the
 * light scene (its top fades out, so the two melt into each other):
 *  - as soon as the dark page shows, the cards fly up from below and wind
 *    into the spiral (spiral.js `enter`): set off by the scroll, but in
 *    their own time;
 *  - the heading and buttons rise in over them the same way, white on the dark
 *    page, once the scene has all but gone;
 *  - once the real heading has scrolled into the same place, it takes over.
 * cards and heading: how far the scene has shifted (0..1) when each sets off
 * (and, going up, turns back).
 */
const ARRIVE = {
  cards: 0.05,
  fly: 3, // seconds for the cards to come in, first to last
  flyOut: 2, // the way out's pace (1: as fast as the way in)
  heading: 0.9,
  wait: 0.3, // seconds the heading lets the cards go first
  rise: 48, // the heading comes from this many px lower
  duration: 1.1,
  stagger: 0.12, // line one, line two, then the buttons
  out: 3.2, // its way out's pace
};

/** The way from the portal to the heading is never left half done: once
 *  scrolling stops between the scene starting to shift up and the heading
 *  standing over the cards, the page glides on to the heading (or, if the last
 *  scroll was upwards, back to where the scene stands in place). */
const LAND = {
  at: 0.6, // where it lands, in screens after the portal has closed
  near: 0.35, // scrolled up by less than this from there: it returns to the heading
  wait: 120, // ms without scrolling before it glides
  crawl: 6, // px per frame; slower than this counts as stopped
  duration: 3.4, // seconds for the whole way; shorter ones take their share
  min: 1.1,
  slip: 0.12, // screens into the way out before it glides on: less is a slip, and stays
  margin: 0.02, // screens; this close to the heading counts as there
};

function initArrival(root: HTMLElement) {
  const bg = root.querySelector<HTMLElement>('.cta_bg');
  const early = root.querySelector<HTMLElement>('[data-cta-early]');
  const hold = root.querySelector<HTMLElement>('.cta_hold');
  const portal = document.querySelector<HTMLElement>('[data-portal]');
  const items = early ? Array.from(early.querySelectorAll<HTMLElement>('[data-cta-early-item]')) : [];
  // each item's own opacity (the second line is dimmed), faded in on top
  const base = items.map((el) => parseFloat(getComputedStyle(el).opacity) || 1);
  const reduced = prefersReducedMotion();
  let burst: Burst | null = null;

  // the cards' own entrance
  const way = { enter: reduced ? 1 : 0 };
  const fly = gsap.to(way, {
    enter: 1,
    duration: ARRIVE.fly,
    ease: 'none', // each card eases on its own (spiral.js)
    paused: true,
    onUpdate: () => burst?.set?.('enter', way.enter),
  });
  let flown = false;
  const bring = (on: boolean) => {
    if (reduced || on === flown) return;
    flown = on;
    if (on) fly.timeScale(1).play();
    else fly.timeScale(ARRIVE.flyOut).reverse();
  };

  // the heading's own entrance
  gsap.set(items, { opacity: 0, y: reduced ? 0 : ARRIVE.rise });
  const rise = gsap.timeline({ paused: true }).to(items, {
    opacity: (i: number) => base[i],
    y: 0,
    duration: reduced ? 0.01 : ARRIVE.duration,
    ease: 'hd.out',
    stagger: reduced ? 0 : ARRIVE.stagger,
  }, reduced ? 0 : ARRIVE.wait);
  let shown: boolean | null = null;
  const show = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    items.forEach((el) => (el.inert = !on)); // the buttons only work while they are there
    if (on) rise.timeScale(1).play();
    else rise.timeScale(ARRIVE.out).reverse();
  };

  // shift: how far the portal's scene has moved up and away (0..1)
  const place = (shift: number) => {
    if (bg) {
      bg.style.visibility = shift > 0 ? '' : 'hidden';
      bg.style.transform = shift < 1 ? `translate3d(0, ${((1 - shift) * 100).toFixed(3)}%, 0)` : '';
    }
    bring(shift >= ARRIVE.cards);
    show(shift >= ARRIVE.heading);
  };

  // the portal has closed once its bottom reaches the bottom of the screen
  const since = () =>
    portal ? (innerHeight - portal.getBoundingClientRect().bottom) / innerHeight : -root.getBoundingClientRect().top / innerHeight;
  if (portal) {
    const follow = (st: ScrollTrigger) => place(exitShift(portalProgress(st)));
    const st = ScrollTrigger.create({ trigger: portal, start: PORTAL_START, end: 'bottom bottom', onUpdate: follow, onRefresh: follow });
    follow(st);
    if (!reduced) initLanding(st, since);
  } else {
    place(1);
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
      b.set?.('enter', way.enter);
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
    const open = portalScrollAt(portal, CLOSE_START) + HOLD * px; // where the scene starts to shift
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
