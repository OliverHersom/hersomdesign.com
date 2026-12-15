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
import { ScrollTrigger, prefersReducedMotion } from './motion';

/** where in the section's scroll the portal is fully open, and starts closing */
export const OPEN_END = 0.3;
export const CLOSE_START = 0.88;

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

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

  ScrollTrigger.create({
    trigger: section,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (st) => {
      state.p = st.progress;
      placeCopy();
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
