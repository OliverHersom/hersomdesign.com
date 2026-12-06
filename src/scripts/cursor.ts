/**
 * Label cursor that follows the pointer over [data-cursor] targets.
 * Fine pointers only; touch devices keep the native behaviour.
 */
import { gsap } from './motion';

export function initCursor() {
  const el = document.querySelector<HTMLElement>('[data-cursor-el]');
  const label = el?.querySelector<HTMLElement>('[data-cursor-label]');
  const pill = el?.querySelector<HTMLElement>('.cursor_pill');
  if (!el || !label || !pill) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const xTo = gsap.quickTo(el, 'x', { duration: 0.35, ease: 'power3.out' });
  const yTo = gsap.quickTo(el, 'y', { duration: 0.35, ease: 'power3.out' });

  let target: HTMLElement | null = null;
  let pointer: { x: number; y: number } | null = null;

  const labelFor = (t: HTMLElement) =>
    t.classList.contains('is-active') && t.dataset.cursorActive ? t.dataset.cursorActive : (t.dataset.cursor ?? '');

  function setTarget(next: HTMLElement | null) {
    if (next === target) return;
    const wasShown = !!target;
    target = next;
    if (target) {
      label!.textContent = labelFor(target);
      if (!wasShown) {
        gsap.to(el!, { autoAlpha: 1, duration: 0.25, ease: 'power2.out', overwrite: 'auto' });
        gsap.fromTo(pill!, { scale: 0.6 }, { scale: 1, duration: 0.5, ease: 'hd.out', overwrite: 'auto' });
      }
    } else {
      gsap.to(el!, { autoAlpha: 0, duration: 0.2, ease: 'power2.in', overwrite: 'auto' });
      gsap.to(pill!, { scale: 0.6, duration: 0.2, ease: 'power2.in', overwrite: 'auto' });
    }
  }

  const targetAt = (x: number, y: number) =>
    document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-cursor]') ?? null;

  window.addEventListener(
    'pointermove',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY };
      xTo(e.clientX);
      yTo(e.clientY);
      setTarget((e.target as Element | null)?.closest<HTMLElement>('[data-cursor]') ?? null);
    },
    { passive: true },
  );

  // Scrolling moves content under a still pointer: re-check what is under it.
  window.addEventListener('scroll', () => pointer && setTarget(targetAt(pointer.x, pointer.y)), { passive: true });

  document.documentElement.addEventListener('pointerleave', () => setTarget(null));

  // Targets can change their label (e.g. sound on/off).
  document.addEventListener('cursor:update', (e) => {
    if (e.target === target) label.textContent = labelFor(target);
  });
}
