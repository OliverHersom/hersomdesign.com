/**
 * The portal section (Portal.astro): scroll and copy.
 *
 * This part is small and loads with the page. The WebGL world (three.js, the
 * hand, the glass mark: portal-world.ts) is fetched only when the section is
 * about two screens away, so the homepage doesn't pay for it up front.
 *
 * Scroll drives everything (progress 0 → 1 over the section):
 *   0 – OPEN_END      the portal opens and the camera flies in
 *   OPEN_END – CLOSE  white: the hand rises to the mark, the copy scrolls;
 *                     at the end both fly out the top and the CTA's cards
 *                     fade in over the white (Cta.astro overlaps this part)
 *   CLOSE – 1         the portal closes round the cards, the page is dark again
 */
import { ScrollTrigger, getLenis, prefersReducedMotion } from './motion';

/** where in the section's scroll the portal is fully open, and starts closing */
export const OPEN_END = 0.3;
export const CLOSE_START = 0.88;

/** where the section's progress starts: its top this far down the screen,
 *  which is where the services' gradient fades out (scene-backdrop.ts: the
 *  services' bottom at 60%), so the portal opens as the gradient goes, while
 *  the section is still sliding up into place */
export const PORTAL_START = 'top 60%';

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
  const state = { p: 0 };

  // the copy climbs the screen over the white part, whatever happens to WebGL
  const placeCopy = () => {
    const travel = copy.offsetHeight - stage.clientHeight;
    const t = clamp01((state.p - OPEN_END) / (CLOSE_START - OPEN_END));
    copy.style.transform = `translate3d(0, ${(-travel * t).toFixed(1)}px, 0)`;
  };

  // gliding the rest of the way once scrolling stops in the opening
  let idle = 0;
  let gliding = false;
  const settle = (st: ScrollTrigger, down: boolean) => {
    const p = st.progress;
    if (reduced || gliding || p <= SETTLE.margin || p >= OPEN_END - SETTLE.margin) return;
    const to = down ? OPEN_END : 0;
    const lenis = getLenis();
    const y = st.start + to * (st.end - st.start);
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
      state.p = st.progress;
      placeCopy();
      const down = st.direction > 0;
      window.clearTimeout(idle);
      idle = window.setTimeout(() => settle(st, down), SETTLE.wait);
    },
    onRefresh: (st) => {
      state.p = st.progress;
      placeCopy();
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
