/**
 * The shared part of the card ⇄ case page transitions (case-transition.ts on
 * the home page, case-close.ts on the case page): a picture is lifted out of
 * the page as a copy over everything, the page fades to ink around it, and
 * the copy carries the view-transition name `case-hero`, so the browser flies
 * it to the matching picture on the next page (styles in global.css, the
 * hand-off in Base.astro's head).
 */
import { gsap } from './motion';

/** the page fading out round the picture, s */
export const LIFT_FADE = 0.6;
export const transitionsSupported = () => 'PageRevealEvent' in window && CSS.supports('view-transition-name: a');

/** tell the next page (Base.astro's head script) which arrival to play */
export function handOff(kind: 'card' | 'return', card?: string) {
  try {
    sessionStorage.setItem('hd-arrive', kind);
    // the card the case page was opened from, for the way back
    if (card) sessionStorage.setItem('hd-card', card);
  } catch {}
}

export interface Lift {
  overlay: HTMLElement;
  copy: HTMLElement;
  pic: HTMLImageElement;
  remove: () => void;
}

/**
 * Lift `img` (shown inside the rounded `frame`) out of the page. `from` is the
 * picture's transform inside the frame as it is on screen (a parallax), which
 * the copy starts at.
 */
export function lift(frame: HTMLElement, img: HTMLImageElement, from = 'none'): Lift {
  const r = frame.getBoundingClientRect();
  const copy = document.createElement('div');
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, {
    position: 'fixed',
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    overflow: 'hidden',
    borderRadius: getComputedStyle(frame).borderTopLeftRadius,
    // no background: only the picture flies, the frame stays on the old page
    zIndex: '2147483001',
    pointerEvents: 'none',
  });
  const pic = document.createElement('img');
  pic.src = img.currentSrc || img.src;
  pic.alt = '';
  Object.assign(pic.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    transform: from,
    // on the picture, not its rounded box: the flight is clipped to the
    // corner radius itself (global.css), rounded corners would stretch in it
    viewTransitionName: 'case-hero',
  });
  copy.append(pic);

  const overlay = document.createElement('div');
  overlay.setAttribute('aria-hidden', 'true');
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    background: 'var(--color-bg, #09090c)',
    opacity: '0',
    zIndex: '2147483000',
  });
  document.body.append(overlay, copy);

  return {
    overlay,
    copy,
    pic,
    remove: () => {
      overlay.remove();
      copy.remove();
    },
  };
}

/** fade the page out round the copy, the picture settling to the whole image */
export function fadeOut(l: Lift) {
  return Promise.all([
    gsap.to(l.overlay, { opacity: 1, duration: LIFT_FADE, ease: 'power2.inOut' }),
    gsap.to(l.pic, { transform: 'none', duration: LIFT_FADE, ease: 'power3.inOut' }),
  ]);
}
