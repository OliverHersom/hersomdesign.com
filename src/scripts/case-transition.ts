/**
 * Page transitions between the home page's project cards and the case pages.
 *
 * The arriving page opens in a window that grows from the bottom of the screen
 * while the leaving one grows past and dims (cross-document view transitions,
 * styles in global.css);
 * the case page's hero then opens by itself (CaseHero.astro). Nothing waits
 * on the click but the hero's picture, briefly, and that is loaded as soon as
 * the pointer comes over the card.
 *
 * Without cross-document view transitions (Firefox for now) the pages simply
 * change and the hero opens the same way.
 */

/** at most this long waiting for the hero's picture after the click, ms */
const LOAD_WAIT = 250;

/** tell the next page (Base.astro's head script) how it is being opened:
 *  open: a case page, from a card; next: from the case before it;
 *  close: the home page, from a case page */
export function handOff(kind: 'open' | 'next' | 'close') {
  // leaving while this page is still arriving: it is the old one now
  delete document.documentElement.dataset.arrive;
  try {
    sessionStorage.setItem('hd-arrive', kind);
  } catch {}
}

/** a click the page handles itself, not one for a new tab or window */
export const plainClick = (e: MouseEvent) =>
  !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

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

  root.querySelectorAll<HTMLAnchorElement>('a[data-case-srcset]').forEach((link) => {
    let loaded: Promise<unknown> | null = null;
    const load = () => {
      if (loaded) return loaded;
      const img = new Image();
      img.sizes = link.dataset.caseSizes!;
      img.srcset = link.dataset.caseSrcset!;
      return (loaded = img.decode().catch(() => {}));
    };
    link.addEventListener('pointerenter', load);
    link.addEventListener('focus', load);

    link.addEventListener('click', async (e) => {
      if (!plainClick(e)) return;
      e.preventDefault();
      await Promise.race([load(), new Promise((r) => setTimeout(r, LOAD_WAIT))]);
      setHomeBehind(true);
      handOff('open');
      location.href = link.href;
    });
  });
}
