/**
 * The page's scrollbar (Scrollbar.astro): a short progress bar in the middle
 * of the right edge, its fill growing with how far through the page you
 * are. It appears once the hero has scrolled away (and on pages without
 * one, at once) and goes again in the footer. Dragging along it scrubs the
 * page, a click glides there. Goes through Lenis when it runs, so smooth
 * scrolling and the menu's scroll lock (lenis.stop) apply to it too.
 */
import { getLenis } from './motion';

/** it shows once the hero's bottom has risen this far up the screen
 *  (share of the screen's height) */
const SHOW_AFTER = 0.5;
/** ...and goes once the footer's top has risen this far up the screen */
const HIDE_AT_FOOTER = 0.5;

export function initScrollbar() {
  const bar = document.querySelector<HTMLElement>('[data-scrollbar]');
  const track = bar?.querySelector<HTMLElement>('[data-scrollbar-track]');
  const fill = bar?.querySelector<HTMLElement>('[data-scrollbar-fill]');
  // touch screens keep their own overlay bar (it takes no width there)
  if (!bar || !track || !fill || !window.matchMedia('(pointer: fine)').matches) return;
  document.documentElement.classList.add('has-sbar');

  const root = document.documentElement;
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  const footer = document.querySelector<HTMLElement>('[data-footer-glow]');
  let max = 0;

  function measure() {
    max = Math.max(0, root.scrollHeight - window.innerHeight);
    bar!.style.display = max > 0 ? '' : 'none';
    place();
  }

  function place() {
    const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    fill!.style.transform = `scaleY(${p.toFixed(4)})`;
    const vh = window.innerHeight;
    const pastHero = !hero || hero.getBoundingClientRect().bottom < vh * SHOW_AFTER;
    const inFooter = !!footer && footer.getBoundingClientRect().top < vh * HIDE_AT_FOOTER;
    const shown = pastHero && !inFooter;
    bar!.classList.toggle('is-on', shown);
  }

  function scrollTo(y: number, immediate: boolean) {
    const target = Math.min(max, Math.max(0, y));
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(target, { immediate });
    else window.scrollTo({ top: target, behavior: immediate ? 'instant' : 'smooth' });
  }

  // where on the track the pointer is, as a share of the page
  const at = (e: PointerEvent) => {
    const r = track!.getBoundingClientRect();
    return (e.clientY - r.top) / Math.max(1, r.height);
  };

  window.addEventListener('scroll', place, { passive: true });

  // press: glide there; drag: follow the pointer
  bar.addEventListener('pointerdown', (e) => {
    if (!bar.classList.contains('is-on')) return;
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('is-dragging');
    scrollTo(at(e) * max, false);
  });
  bar.addEventListener('pointermove', (e) => {
    if (!bar.hasPointerCapture(e.pointerId)) return;
    scrollTo(at(e) * max, true);
  });
  const release = (e: PointerEvent) => {
    if (bar.hasPointerCapture(e.pointerId)) bar.releasePointerCapture(e.pointerId);
    bar.classList.remove('is-dragging');
  };
  bar.addEventListener('pointerup', release);
  bar.addEventListener('pointercancel', release);

  new ResizeObserver(measure).observe(document.body);
  window.addEventListener('resize', measure);
  measure();
}
