/**
 * The portal section (Portal.astro): scroll and copy.
 *
 * This part is small and loads with the page. The WebGL world (three.js, the
 * hand, the glass mark: portal-world.ts) is fetched only when the section is
 * about two screens away, so the homepage doesn't pay for it up front.
 *
 * Scroll drives everything (progress 0 → 1 over the section):
 *   0 – OPEN_END      the portal opens and the camera flies in
 *   OPEN_END – CLOSE  white: the mission statement holds the middle while
 *                     the mark rises through it (MISSION), then leaves up;
 *                     the hand rises to the mark, the copy scrolls;
 *                     at the end both fly out the top and the CTA's cards
 *                     fade in over the white (Cta.astro overlaps this part)
 *   CLOSE – 1         the portal closes round the cards, the page is dark again
 */
import { gsap, ScrollTrigger, getLenis, prefersReducedMotion } from './motion';
import { liquidLogo } from './liquid-metal';
import logoSvg from '@/assets/icons/logo.svg?raw';

/** where in the section's scroll the portal is fully open, and starts closing
 *  (the section got two screens longer for the mission statement: these
 *  keep the opening and the end where they were in screens) */
export const OPEN_END = 0.236;
export const CLOSE_START = 0.906;

/** The mission statement (section progress): it rises in from below the
 *  screen as the portal finishes opening (in), at an even pace, about as
 *  fast as the page scrolls. It holds the middle while a flat liquid-metal
 *  mark (liquid-metal.ts) rises through it, in a circle the lines part
 *  round (Portal.astro, .pt_hole): from below the screen, up the middle and
 *  out of the top (pass). Then it fades away, drifting up a little (out),
 *  and the 3D glass mark and the hand come (portal-world.ts). ease: how
 *  quickly the words follow (share per frame); drift: how far it rises as
 *  it fades (share of the screen's height). */
export const MISSION = {
  in: [0.185, 0.275],
  pass: [0.27, 0.5],
  out: [0.49, 0.545],
  ease: 0.2,
  drift: 0.06,
};

/** the other copy climbs the screen from here to the closing */
const COPY_FROM = 0.6;

/** what the page shares with the WebGL world: the section's progress */
export type PortalState = { p: number };

/** where the section's progress starts: its top this far down the screen,
 *  which is where the services' gradient fades out (scene-backdrop.ts: the
 *  services' bottom at 60%), so the portal opens as the gradient goes, while
 *  the section is still sliding up into place */
export const PORTAL_START = 'top 60%';

/** Screens of extra scrolling the portal takes to close round the cards.
 *  The section is this much longer (Portal.astro, --pt-close) and the CTA
 *  reaches back over it by as much more (Cta.astro, --cta-lead), so all of
 *  it goes to the closing: everything before keeps its place. */
export const CLOSE_EXTRA = 1.1;

/** the section's progress (0 → 1) at a scroll position: even up to
 *  CLOSE_START, then the closing stretched over its extra screens */
export function portalProgress(st: ScrollTrigger) {
  const extra = CLOSE_EXTRA * window.innerHeight;
  const base = Math.max(1, st.end - st.start - extra); // the length without it
  const d = st.scroll() - st.start;
  const closeAt = CLOSE_START * base;
  if (d <= closeAt) return clamp01(d / base);
  return clamp01(CLOSE_START + ((1 - CLOSE_START) * (d - closeAt)) / (base - closeAt + extra));
}

/** where in the scroll the section reaches progress p (before the closing) */
const portalScrollAt = (st: ScrollTrigger, p: number) =>
  st.start + p * Math.max(1, st.end - st.start - CLOSE_EXTRA * window.innerHeight);

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The portal is never left half open: once scrolling stops partway through
 *  the opening, the page glides on until it is fully open (or, if the last
 *  scroll was upwards, back to where it is shut). */
const SETTLE = {
  wait: 300, // ms without scrolling before it glides
  duration: 3.2, // seconds for a full opening; shorter ones take their share
  min: 1.4,
  margin: 0.01, // this close to shut or open counts as there already
};

export function initPortal(section: HTMLElement) {
  const stage = section.querySelector<HTMLElement>('[data-portal-stage]');
  const canvas = section.querySelector<HTMLCanvasElement>('[data-portal-canvas]');
  const copy = section.querySelector<HTMLElement>('[data-portal-copy]');
  if (!stage || !canvas || !copy) return;

  const reduced = prefersReducedMotion();
  const state: PortalState = { p: 0 };

  // the copy climbs the screen over the white part, whatever happens to WebGL
  const placeCopy = () => {
    const travel = copy.offsetHeight - stage.clientHeight;
    const t = clamp01((state.p - COPY_FROM) / (CLOSE_START - COPY_FROM));
    copy.style.transform = `translate3d(0, ${(-travel * t).toFixed(1)}px, 0)`;
  };

  const placeMission = initMission(section, stage, state);
  const place = () => {
    placeCopy();
    placeMission();
  };

  // gliding the rest of the way once scrolling stops in the opening
  let idle = 0;
  let gliding = false;
  const settle = (st: ScrollTrigger, down: boolean) => {
    const p = portalProgress(st);
    if (reduced || gliding || p <= SETTLE.margin || p >= OPEN_END - SETTLE.margin) return;
    const to = down ? OPEN_END : 0;
    const lenis = getLenis();
    const y = portalScrollAt(st, to);
    const dur = Math.max(SETTLE.min, (SETTLE.duration * Math.abs(to - p)) / OPEN_END);
    if (lenis) {
      gliding = true;
      lenis.scrollTo(y, {
        duration: dur,
        // starts gently and gathers pace, like leaning in, then lands softly
        easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
        onComplete: () => (gliding = false),
      });
      // the reader can take over at any time; free the glide again after it
      window.setTimeout(() => (gliding = false), dur * 1000 + 100);
    } else {
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  };

  ScrollTrigger.create({
    trigger: section,
    start: PORTAL_START,
    end: 'bottom bottom',
    onUpdate: (st) => {
      state.p = portalProgress(st);
      place();
      const down = st.direction > 0;
      window.clearTimeout(idle);
      idle = window.setTimeout(() => settle(st, down), SETTLE.wait);
    },
    onRefresh: (st) => {
      state.p = portalProgress(st);
      place();
    },
  });

  const flat = () => section.classList.add('is-flat');

  // fetch and build the world when the section is about two screens away
  const io = new IntersectionObserver(
    async (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      let world: { run(on: boolean): void };
      try {
        const { buildWorld } = await import('./portal-world');
        world = await buildWorld(stage, canvas, state, reduced);
      } catch (err) {
        console.warn('[portal] no WebGL', err);
        flat();
        return;
      }
      // draw only while the section is on screen
      ScrollTrigger.create({
        trigger: section,
        start: 'top bottom',
        end: 'bottom top',
        onToggle: (st) => world.run(st.isActive),
      });
      world.run(ScrollTrigger.isInViewport(section));
    },
    { rootMargin: '200% 0px' },
  );
  io.observe(section);
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * The mission statement: it rises from below the screen into the middle,
 * holds, then scrolls up and out (MISSION). A circle (the hole) rises on
 * the mark's path meanwhile, and each line parts round it: the words left
 * of its middle move left, the rest right, just far enough to clear the
 * circle at that line's height, so the gap reads as round.
 */
function initMission(section: HTMLElement, stage: HTMLElement, state: PortalState) {
  const text = section.querySelector<HTMLElement>('[data-portal-mission]');
  const hole = section.querySelector<HTMLElement>('[data-portal-hole]');
  const metalCanvas = section.querySelector<HTMLCanvasElement>('[data-portal-metal]');
  if (!text || !hole) return () => {};

  // the liquid-metal mark in the circle (no WebGL2: plain silver)
  let metal: ReturnType<typeof liquidLogo> | null = null;
  if (metalCanvas) {
    try {
      metal = liquidLogo(metalCanvas, logoSvg);
      const m = metal;
      new ResizeObserver(() => m.resize()).observe(metalCanvas);
    } catch (err) {
      console.warn('[portal] no liquid metal', err);
    }
  }
  const reduced = prefersReducedMotion();
  const born = performance.now();

  // the lines and their words, laid out (px in the statement, before parting)
  type Word = { el: HTMLElement; l: number; r: number; x: number };
  type Line = { el: HTMLElement; top: number; h: number; words: Word[] };
  const lines: Line[] = [...text.querySelectorAll<HTMLElement>('.pt_line')].map((el) => ({
    el,
    top: 0,
    h: 0,
    words: [...el.querySelectorAll<HTMLElement>('.pt_word')].map((w) => ({ el: w, l: 0, r: 0, x: 0 })),
  }));
  const measure = () =>
    lines.forEach((L) => {
      L.top = L.el.offsetTop;
      L.h = L.el.offsetHeight;
      L.words.forEach((w) => {
        w.l = L.el.offsetLeft + w.el.offsetLeft;
        w.r = w.l + w.el.offsetWidth;
      });
    });
  new ResizeObserver(measure).observe(text);
  document.fonts.ready.then(measure);

  // the hole: its centre on the stage (px) and radius
  const c = { x: 0, y: 0, r: 0 };

  // where the statement and the hole are, from the scroll
  const place = () => {
    const W = stage.clientWidth;
    const H = stage.clientHeight;
    const p = state.p;
    const off = H / 2 + text.offsetHeight / 2 + 40; // fully off screen, either way
    const [i0, i1] = MISSION.in;
    const [o0, o1] = MISSION.out;
    let y = 0;
    let fade = 0;
    if (p <= i0) y = off;
    else if (p < i1) y = off * (1 - (p - i0) / (i1 - i0));
    else if (p > o0) {
      fade = clamp01((p - o0) / (o1 - o0));
      y = -MISSION.drift * H * fade;
    }
    text.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
    text.style.opacity = fade ? String(1 - fade) : '';
    text.style.visibility = fade >= 1 ? 'hidden' : '';

    c.r = hole.offsetWidth / 2;
    // from just under the screen to just over it, at an even pace
    const t = clamp01((p - MISSION.pass[0]) / (MISSION.pass[1] - MISSION.pass[0]));
    const from = H + c.r;
    c.x = W / 2;
    c.y = from + (-c.r - from) * t;
    hole.style.transform = `translate3d(${(c.x - c.r).toFixed(1)}px, ${(c.y - c.r).toFixed(1)}px, 0)`;
  };

  // each frame, while the statement is about: the metal flows, and the
  // lines part round the hole
  let moved = false;
  gsap.ticker.add(() => {
    const p = state.p;
    if (metal && p > MISSION.pass[0] && p < MISSION.pass[1]) metal.draw(reduced ? 0 : (performance.now() - born) / 1000);
    if ((p < MISSION.in[0] || p > MISSION.out[1]) && !moved) return;
    const box = text.getBoundingClientRect(); // as moved this frame
    const st = stage.getBoundingClientRect();
    const cx = st.left + c.x - box.left; // the hole, in the statement's terms
    const cy = st.top + c.y - box.top;
    moved = false;
    lines.forEach((L) => {
      // how far the circle reaches across this line, either side of its middle
      const d = Math.max(0, Math.abs(L.top + L.h / 2 - cy) - L.h * 0.3);
      let left = 0;
      let right = 0;
      if (d < c.r) {
        const half = Math.sqrt(c.r * c.r - d * d);
        let inL = -Infinity; // the innermost edges of each side's words
        let inR = Infinity;
        L.words.forEach((w) => {
          if ((w.l + w.r) / 2 < cx) inL = Math.max(inL, w.r);
          else inR = Math.min(inR, w.l);
        });
        left = Math.min(0, cx - half - inL);
        right = Math.max(0, cx + half - inR);
      }
      L.words.forEach((w) => {
        const to = (w.l + w.r) / 2 < cx ? left : right;
        const x = Math.abs(to - w.x) < 0.1 ? to : w.x + (to - w.x) * MISSION.ease;
        if (x !== 0) moved = true;
        if (x === w.x) return;
        w.x = x;
        w.el.style.transform = x ? `translate3d(${x.toFixed(1)}px, 0, 0)` : '';
      });
    });
  });

  return place;
}
