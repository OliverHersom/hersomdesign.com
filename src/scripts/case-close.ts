/**
 * The case page's close button: back to the home page, where the visitor
 * left it, playing the card's flight in reverse. The page fades to ink round
 * the hero picture (page-lift.ts), then the browser goes back in history and
 * the picture flies into its card (case-transition.ts takes over there).
 *
 * Opened some other way (a shared link, a reload with no home page behind
 * it), the button is a plain link to the home page's projects.
 */
import { getLenis, prefersReducedMotion } from './motion';
import { fadeOut, handOff, lift, transitionsSupported, type Lift } from './page-lift';
import { url } from '@/lib/url';

/** the page this one was opened from is the home page, one step back:
 *  straight from a card, or through next projects, which each replaced the
 *  case page before them in history (case-next.ts; the flag: case-transition.ts) */
function homeIsBehind() {
  if (history.length < 2) return false;
  try {
    if (sessionStorage.getItem('hd-home-behind') === '1') return true;
  } catch {}
  if (!document.referrer) return false;
  try {
    const from = new URL(document.referrer);
    return from.origin === location.origin && from.pathname.replace(/\/$/, '') === url('/').replace(/\/$/, '');
  } catch {
    return false;
  }
}

/** scrolled far down, the hero is far above the screen: its flight home
 *  starts no further up than this much above the screen's top edge, px */
const FROM_ABOVE = 24;

export function initCaseClose(button: HTMLAnchorElement) {
  let lifted: Lift | null = null;
  const hero = document.querySelector<HTMLElement>('.case_hero-media .case_media');

  button.addEventListener('click', async (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const back = homeIsBehind();
    const img = hero?.querySelector('img');
    if (!transitionsSupported() || prefersReducedMotion() || !hero || !img) {
      if (back) {
        e.preventDefault();
        history.back();
      }
      return;
    }
    e.preventDefault();
    if (lifted) return;
    getLenis()?.stop();

    // the copy takes over the hero's name: one per page
    hero.style.viewTransitionName = 'none';
    lifted = lift(hero, img);
    // scrolled far down, the hero is far above the screen: a flight from
    // there would rush in. Start it just out of sight above the top edge
    const r = hero.getBoundingClientRect();
    if (r.top < -r.height - FROM_ABOVE) lifted.copy.style.top = `${-r.height - FROM_ABOVE}px`;
    await fadeOut(lifted);

    handOff('return', button.dataset.caseSlug);
    if (back) history.back();
    else location.href = button.href;
  });

  // forward again to this page, out of the back/forward cache: as it was
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted || !lifted) return;
    lifted.remove();
    lifted = null;
    if (hero) hero.style.viewTransitionName = '';
    getLenis()?.start();
  });
}
