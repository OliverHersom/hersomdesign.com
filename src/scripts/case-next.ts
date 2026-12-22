/**
 * Keep scrolling to open the next project (CaseNext.astro).
 *
 * While the stage is pinned, scroll progress (0 → 1) drives it:
 *   - the line under "(Keep scrolling)" fills all the way;
 *   - after a short hold the next project's card grows from the middle of the
 *     screen into exactly where the next page's hero sits (this page's hero,
 *     at the top of the page: the template is the same), as the name fades;
 *   - at the very end the picture is lifted out (page-lift.ts) and the next
 *     page opens. Its hero takes the picture over (the 'card' arrival in
 *     Base.astro and global.css), so it only settles the last few px.
 *
 * The next page replaces this one in history: Close there still goes back
 * to the home page the visitor came from (case-close.ts).
 */
import { getLenis, gsap, prefersReducedMotion, ScrollTrigger } from './motion';
import { handOff, lift, transitionsSupported } from './page-lift';

/** share of the scroll the card holds still before it starts to grow */
const HOLD = 0.2;
/** the card at the start: this wide (px, at most), and at most this tall (share of the screen) */
const START_W = 380;
const START_H = 0.45;
/** the name fades out over this part of the scroll (it stays while the card
 *  grows, and goes as the card settles into the hero's place) */
const TEXT_OUT = [0.55, 0.9] as const;
/** the page fading out round the picture at the end, s */
const FADE = 0.3;

type Box = { left: number; top: number; width: number; height: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = gsap.parseEase('power2.inOut');

export function initCaseNext(section: HTMLElement) {
  if (prefersReducedMotion()) return;
  const frame = section.querySelector<HTMLElement>('[data-next-frame]');
  const img = frame?.querySelector('img');
  const text = section.querySelector<HTMLElement>('[data-next-text]');
  const hint = section.querySelector<HTMLElement>('[data-next-hint]');
  const fill = section.querySelector<HTMLElement>('[data-next-fill]');
  const hero = document.querySelector<HTMLElement>('.case_hero-media .case_media');
  if (!frame || !img || !text || !hint || !fill) return;

  const ratio = Number(section.dataset.nextRatio) || 16 / 9;
  const href = section.dataset.nextHref!;
  // the full-size file, ahead of time: it is what the next page shows first
  img.loading = 'eager';

  let from: Box;
  let to: Box;
  const measure = () => {
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    let w = Math.min(vw * 0.26, START_W);
    if (w / ratio > vh * START_H) w = vh * START_H * ratio;
    from = { left: (vw - w) / 2, top: (vh - w / ratio) / 2, width: w, height: w / ratio };
    // where the next page's hero sits with the page at its top
    const r = hero?.getBoundingClientRect();
    to = r
      ? { left: r.left, top: r.top + window.scrollY, width: r.width, height: r.width / ratio }
      : { left: 0, top: 0, width: vw, height: vw / ratio };
  };
  measure();

  // the frame is placed in screen px from here on
  Object.assign(frame.style, { translate: 'none', aspectRatio: 'auto' });

  let going = false;
  const apply = (p: number) => {
    const g = ease(clamp01((p - HOLD) / (1 - HOLD)));
    frame.style.left = `${from.left + (to.left - from.left) * g}px`;
    frame.style.top = `${from.top + (to.top - from.top) * g}px`;
    frame.style.width = `${from.width + (to.width - from.width) * g}px`;
    frame.style.height = `${from.height + (to.height - from.height) * g}px`;
    fill.style.transform = `scaleX(${p})`;
    const t = clamp01((p - TEXT_OUT[0]) / (TEXT_OUT[1] - TEXT_OUT[0]));
    text.style.opacity = String(1 - t);
    text.style.filter = t > 0 ? `blur(${t * 10}px)` : '';
    text.style.transform = `translateY(${-t * 24}px)`;
    hint.style.opacity = String(1 - clamp01((p - 0.85) / 0.15));
    if (p >= 0.999) go();
  };

  const go = async () => {
    if (going) return;
    going = true;
    getLenis()?.stop();
    if (transitionsSupported()) {
      // the copy carries the hero's transition name: one per page
      if (hero) hero.style.viewTransitionName = 'none';
      const l = lift(frame, img);
      await gsap.to(l.overlay, { opacity: 1, duration: FADE, ease: 'power2.inOut' });
      handOff('card', section.dataset.nextSlug);
    }
    location.replace(href);
  };

  const st = ScrollTrigger.create({
    trigger: section,
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (self) => apply(self.progress),
    onRefresh: (self) => {
      measure();
      apply(self.progress);
    },
  });
  apply(st.progress);

  // a click on the name goes straight there
  text.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go();
  });
}
