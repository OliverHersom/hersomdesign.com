/**
 * Home page card → case study page, and back.
 *
 * Out: on click the card's picture is lifted out over the page (page-lift.ts),
 * which fades to ink round it while the case page's hero image loads. Then
 * the browser navigates, and the cross-document view transition flies the
 * picture into the hero's place while the case page fades and rises in.
 *
 * Back (the case page's close button, case-close.ts): the case page goes
 * back in history, Base.astro's head names this card for the hero, and the
 * hero flies back into it while the page fades and rises in round it.
 *
 * Without cross-document view transitions (Firefox for now), with reduced
 * motion, or for a new-tab click, the link just works as a link.
 */
import { getLenis, gsap, prefersReducedMotion } from './motion';
import { fadeOut, handOff, lift, transitionsSupported, type Lift } from './page-lift';

/** the card's bend, hover smear and wave ease away for this long before its
 *  picture is lifted out, so the plain copy takes over from a flat card, ms */
const SETTLE = 420;
/** at most this long waiting for the hero image, after the fade, ms */
const LOAD_WAIT = 900;

function preload(srcset: string, sizes: string) {
  const img = new Image();
  img.sizes = sizes;
  img.srcset = srcset;
  return img.decode().catch(() => {});
}

/** the home page is one step back from the case pages opened from it (case-close.ts) */
const setHomeBehind = (on: boolean) => {
  try {
    if (on) sessionStorage.setItem('hd-home-behind', '1');
    else sessionStorage.removeItem('hd-home-behind');
  } catch {}
};

export function initCaseTransition(root: HTMLElement) {
  // on the home page: nothing is behind a case page opened from elsewhere
  setHomeBehind(false);
  window.addEventListener('pageshow', (e) => e.persisted && setHomeBehind(false));

  /** the picture lifted out of the card that was clicked, and that card's image box */
  let lifted: { l: Lift; link: HTMLAnchorElement } | null = null;
  let busy = false; // a card was clicked and is on its way

  root.querySelectorAll<HTMLAnchorElement>('a[data-case-srcset]').forEach((link) => {
    link.addEventListener('click', async (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      setHomeBehind(true);
      if (!transitionsSupported() || prefersReducedMotion()) return;
      const media = link.querySelector<HTMLElement>('[data-work-media]');
      const inner = link.querySelector<HTMLElement>('[data-work-inner]');
      const img = link.querySelector<HTMLImageElement>('img');
      if (!media || !inner || !img) return;
      e.preventDefault();
      if (busy) return;
      busy = true;
      getLenis()?.stop();

      const loaded = preload(link.dataset.caseSrcset!, link.dataset.caseSizes!);
      // the card settles first: the glass eases flat, the picture back to its place
      link.dispatchEvent(new Event('case:settle'));
      gsap.to(inner, { x: 0, y: 0, duration: SETTLE / 1000, ease: 'power2.out', overwrite: 'auto' });
      await new Promise((r) => setTimeout(r, SETTLE));
      // the copy starts as the card shows it (parallax and all)
      const l = lift(media, img, getComputedStyle(inner).transform);
      lifted = { l, link };
      await fadeOut(l);
      await Promise.race([loaded, new Promise((r) => setTimeout(r, LOAD_WAIT))]);

      handOff('card', link.dataset.caseCard);
      location.href = link.href;
    });
  });

  // back from the case page out of the back/forward cache: the card comes
  // back as it was (Base.astro's head names it for the hero's flight home)
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || !lifted) return;
    lifted.l.remove();
    // flown back into (the 'return' arrival) or just shown again
    lifted.link.dispatchEvent(new Event(document.documentElement.dataset.arrive === 'return' ? 'case:land' : 'case:unsettle'));
    lifted = null;
    busy = false;
    getLenis()?.start();
  });
}
