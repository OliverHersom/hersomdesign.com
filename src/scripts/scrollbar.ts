/**
 * The custom scrollbar (Scrollbar.astro). The thumb follows the scroll and
 * the page's height; dragging it scrolls the page, a click on the track
 * glides there. Goes through Lenis when it runs, so smooth scrolling and
 * the menu's scroll lock (lenis.stop) apply to it too.
 */
import { getLenis } from './motion';

const MIN_THUMB = 40; // px
const IDLE = 900; // ms after the last scroll before it fades

export function initScrollbar() {
  const bar = document.querySelector<HTMLElement>('[data-scrollbar]');
  const thumb = bar?.querySelector<HTMLElement>('[data-scrollbar-thumb]');
  // touch screens keep their own overlay bar (it takes no width there)
  if (!bar || !thumb || !window.matchMedia('(pointer: fine)').matches) return;
  document.documentElement.classList.add('has-sbar');

  const root = document.documentElement;
  let thumbH = 0;
  let track = 0;
  let max = 0;
  let idle: number | undefined;

  const pad = () => parseFloat(getComputedStyle(bar).getPropertyValue('--sbar-pad')) || 6;

  function measure() {
    const vh = window.innerHeight;
    max = Math.max(0, root.scrollHeight - vh);
    track = vh - pad() * 2;
    thumbH = max > 0 ? Math.max(MIN_THUMB, (track * vh) / root.scrollHeight) : 0;
    thumb!.style.height = `${thumbH}px`;
    bar!.style.display = max > 0 ? '' : 'none';
    place();
  }

  function place() {
    const y = max > 0 ? (window.scrollY / max) * (track - thumbH) : 0;
    thumb!.style.transform = `translateY(${pad() + y}px)`;
  }

  function wake() {
    bar!.classList.add('is-active');
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      if (!bar!.classList.contains('is-dragging')) bar!.classList.remove('is-active');
    }, IDLE);
  }

  function scrollTo(y: number, immediate: boolean) {
    const target = Math.min(max, Math.max(0, y));
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(target, { immediate });
    else window.scrollTo({ top: target, behavior: immediate ? 'instant' : 'smooth' });
  }

  window.addEventListener(
    'scroll',
    () => {
      place();
      wake();
    },
    { passive: true },
  );

  // drag the thumb
  let startY = 0;
  let startScroll = 0;
  thumb.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    thumb.setPointerCapture(e.pointerId);
    startY = e.clientY;
    startScroll = window.scrollY;
    bar.classList.add('is-dragging', 'is-active');
  });
  thumb.addEventListener('pointermove', (e) => {
    if (!thumb.hasPointerCapture(e.pointerId)) return;
    const per = max / Math.max(1, track - thumbH); // page px per thumb px
    scrollTo(startScroll + (e.clientY - startY) * per, true);
  });
  const release = (e: PointerEvent) => {
    if (thumb.hasPointerCapture(e.pointerId)) thumb.releasePointerCapture(e.pointerId);
    bar.classList.remove('is-dragging');
    wake();
  };
  thumb.addEventListener('pointerup', release);
  thumb.addEventListener('pointercancel', release);

  // click the track: glide so the thumb centres there
  bar.addEventListener('pointerdown', (e) => {
    if (e.target === thumb) return;
    const at = (e.clientY - pad() - thumbH / 2) / Math.max(1, track - thumbH);
    scrollTo(at * max, false);
  });

  new ResizeObserver(measure).observe(document.body);
  window.addEventListener('resize', measure);
  measure();
}
