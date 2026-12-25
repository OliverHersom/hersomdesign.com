/**
 * The portal section (Portal.astro): scroll.
 *
 * This part is small and loads with the page. The WebGL world (three.js and
 * the water channel: portal-world.ts, water/) is fetched only when the
 * section is about two screens away, so the homepage doesn't pay for it up
 * front.
 *
 * Scroll drives everything (progress 0 → 1 over the section):
 *   0 – OPEN_END      the portal opens onto the channel; the camera glides in
 *   OPEN_END – CLOSE  the mission statement appears, floating over the water
 *                     (MISSION); the camera slows and nears it while its ring
 *                     fills over about two screens, flies through the ring,
 *                     and the camera glides down the channel to the stairs
 *   CLOSE – 1         the whole scene shifts up and away (exitShift), the dark
 *                     page rising from below it with the CTA's cards (cta.ts)
 */
import { ScrollTrigger, getLenis, prefersReducedMotion } from './motion';

/** where in the section's scroll the portal is fully open, and starts closing
 *  (the section is three screens longer for the mission statement: these
 *  keep the opening and the closing as long as they were) */
export const OPEN_END = 0.2576;
export const CLOSE_START = 0.9;

/** The mission statement, hanging in the air in the water world
 *  (portal-world.ts, portal-statement.ts), in section progress: once the
 *  portal is open and the camera has glided a short way into the channel,
 *  it appears (in); the camera drifts towards
 *  it while its ring fills from the top, clockwise, over about two screens
 *  of scrolling (fill); then it flies through the ring (out) and on down
 *  the channel. */
export const MISSION = { in: [0.309, 0.35], fill: [0.34, 0.548], out: [0.548, 0.6] };

/** what the page shares with the WebGL world: the section's progress */
export type PortalState = { p: number };

/** where the section's progress starts: its top this far down the screen,
 *  which is where the services' gradient fades out (scene-backdrop.ts: the
 *  services' bottom at 60%), so the portal opens as the gradient goes, while
 *  the section is still sliding up into place */
export const PORTAL_START = 'top 60%';

/** Screens of extra scrolling the scene takes to shift up and away.
 *  The section is this much longer (Portal.astro, --pt-close) and the CTA
 *  reaches back over it by as much more (Cta.astro, --cta-lead), so all of
 *  it goes to the way out: everything before keeps its place. */
export const CLOSE_EXTRA = 0.6;

/** Screens of scrolling the end scene rests for, the camera at the stairs,
 *  before it starts to shift up: so nobody scrolls into it by accident
 *  (Portal.astro, --pt-hold). */
export const HOLD = 1;

/** the section's progress (0 → 1) at a scroll position: even up to
 *  CLOSE_START, resting there for HOLD, then the closing stretched over its extra screens */
export function portalProgress(st: ScrollTrigger) {
  const extra = CLOSE_EXTRA * window.innerHeight;
  const hold = HOLD * window.innerHeight;
  const base = Math.max(1, st.end - st.start - extra - hold); // the length without them
  const closeAt = CLOSE_START * base;
  let d = st.scroll() - st.start;
  if (d <= closeAt) return clamp01(d / base);
  d = Math.max(closeAt, d - hold);
  return clamp01(CLOSE_START + ((1 - CLOSE_START) * (d - closeAt)) / (base - closeAt + extra));
}

/** How far the end scene has shifted up and away at progress p: 0 in place,
 *  1 gone, setting off and arriving softly. The WebGL picture
 *  (portal-world.ts) and the cards below it (cta.ts) both follow this. */
export const exitShift = (p: number) => {
  const k = clamp01((p - CLOSE_START) / (1 - CLOSE_START) / 0.94);
  return k * k * (3 - 2 * k);
};

/** where in the scroll the section reaches progress p (before the closing) */
export const portalScrollAt = (st: ScrollTrigger, p: number) =>
  st.start + p * Math.max(1, st.end - st.start - (CLOSE_EXTRA + HOLD) * window.innerHeight);

/** While the portal's world fills the whole screen, whatever lies behind it
 *  (the page's backdrop scene, the CTA's cards) need not be drawn: it pauses,
 *  told by this. fn is called at once, then on every change. */
let covered = false;
const coverFns = new Set<(on: boolean) => void>();
export function onPortalCover(fn: (on: boolean) => void) {
  coverFns.add(fn);
  fn(covered);
}
export function setPortalCover(on: boolean) {
  if (on === covered) return;
  covered = on;
  coverFns.forEach((fn) => fn(on));
}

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
  if (!stage || !canvas) return;

  const reduced = prefersReducedMotion();
  const state: PortalState = { p: 0 };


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
      const down = st.direction > 0;
      window.clearTimeout(idle);
      idle = window.setTimeout(() => settle(st, down), SETTLE.wait);
    },
    onRefresh: (st) => {
      state.p = portalProgress(st);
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
  // ?perf: how it runs on this machine, in a small box
  if (new URLSearchParams(location.search).has('perf')) import('./portal-perf').then((m) => m.mountPerf());
}
