/**
 * Osmo "Footer Parallax Effect" (components/Footer.astro), as supplied:
 * scrubbed while the footer's top goes from the bottom of the screen to the
 * top, the inner footer comes from yPercent -25 and the dark veil from 0.5.
 */
import { gsap, getLenis, prefersReducedMotion } from './motion';

/** Footer's back-to-top button: Lenis when it runs, native scroll otherwise. */
export function initBackToTop() {
  document.querySelectorAll<HTMLElement>('[data-footer-top]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lenis = getLenis();
      if (lenis) lenis.scrollTo(0, { duration: 1.6 });
      else window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
  });
}

export function initFooterParallax() {
  if (prefersReducedMotion()) return;
  document.querySelectorAll<HTMLElement>('[data-footer-parallax]').forEach((el) => {
    const tl = gsap.timeline({
      scrollTrigger: {
        trigger: el,
        start: 'clamp(top bottom)',
        end: 'clamp(top top)',
        scrub: true,
      },
    });

    const inner = el.querySelector('[data-footer-parallax-inner]');
    const dark = el.querySelector('[data-footer-parallax-dark]');

    if (inner) {
      tl.from(inner, {
        yPercent: -25,
        ease: 'linear',
      });
    }

    if (dark) {
      tl.from(
        dark,
        {
          opacity: 0.5,
          ease: 'linear',
        },
        '<',
      );
    }
  });
}
