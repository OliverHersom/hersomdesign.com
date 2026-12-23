/**
 * The case page's close button: back to the home page, where the visitor left
 * it, with the same opening window that brought the case (global.css, the
 * 'close' arrival).
 *
 * Opened some other way (a shared link, a reload with no home page behind
 * it), the button is a plain link to the home page's projects.
 */
import { handOff, plainClick } from './case-transition';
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

export function initCaseClose(button: HTMLAnchorElement) {
  button.addEventListener('click', (e) => {
    if (!plainClick(e)) return;
    handOff('close');
    if (!homeIsBehind()) return;
    e.preventDefault();
    history.back();
  });
}
