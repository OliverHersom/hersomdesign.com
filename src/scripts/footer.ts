import { getLenis, prefersReducedMotion } from './motion';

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
