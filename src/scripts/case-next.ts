/**
 * Keep scrolling to open the next project (CaseNext.astro).
 *
 * While the stage is pinned, scroll progress (0 → 1) drives it:
 *   - the line under "(Keep scrolling)" fills all the way;
 *   - after a short hold the next project's card grows from the middle of the
 *     screen until it fills it, as the name fades;
 *   - at the very end the next page opens. Its hero is the same picture over
 *     the same screen, so the picture holds and only the text comes in (the
 *     'next' arrival in Base.astro and global.css).
 *
 * The next page replaces this one in history: Close there still goes back
 * to the home page the visitor came from (case-close.ts).
 */
import { handOff, plainClick } from './case-transition';
import { getLenis, gsap, prefersReducedMotion, ScrollTrigger } from './motion';

/** share of the scroll the card holds still before it starts to grow */
const HOLD = 0.2;
/** the card at the start (426 × 321 at 1440): its shape, its width (share of the
 *  screen's, within these px), and at most this tall (share of the screen) */
const RATIO = 426 / 321;
const START_W = 0.296;
const START_PX = [180, 568] as const;
const START_H = 0.45;
/** the name fades out over this part of the scroll (it stays while the card
 *  grows, and goes as the card comes to fill the screen) */
const TEXT_OUT = [0.55, 0.9] as const;
/** the dimmer over the picture clears from here to the end: the next page's
 *  hero shows the picture without it, so nothing jumps as that page opens */
const DIM_OUT = 0.9;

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
  const shade = section.querySelector<HTMLElement>('[data-next-shade]');
  const dim = section.querySelector<HTMLElement>('[data-next-dim]');
  const stage = frame?.parentElement;
  if (!frame || !img || !text || !hint || !fill || !shade || !dim || !stage) return;

  const href = section.dataset.nextHref!;
  // the full-size file, ahead of time: it is what the next page shows first
  img.loading = 'eager';

  let from: Box;
  let to: Box;
  let radius = 0;
  const measure = () => {
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    let w = Math.min(Math.max(vw * START_W, START_PX[0]), START_PX[1]);
    if (w / RATIO > vh * START_H) w = vh * START_H * RATIO;
    from = { left: (vw - w) / 2, top: (vh - w / RATIO) / 2, width: w, height: w / RATIO };
    to = { left: 0, top: 0, width: vw, height: stage.clientHeight };
    radius = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--radius-media')) || 0;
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
    frame.style.borderRadius = `${radius * (1 - g)}px`;
    shade.style.opacity = String(g);
    dim.style.opacity = String(1 - clamp01((p - DIM_OUT) / (1 - DIM_OUT)));
    fill.style.transform = `scaleX(${p})`;
    const t = clamp01((p - TEXT_OUT[0]) / (TEXT_OUT[1] - TEXT_OUT[0]));
    text.style.opacity = String(1 - t);
    text.style.filter = t > 0 ? `blur(${t * 10}px)` : '';
    text.style.transform = `translateY(${-t * 24}px)`;
    hint.style.opacity = String(1 - clamp01((p - 0.85) / 0.15));
    if (p >= 0.999) go('next');
  };

  const go = (kind: 'next' | 'open') => {
    if (going) return;
    going = true;
    getLenis()?.stop();
    // scrolled to the end, the picture carries over; a click before that
    // opens the page like a card does
    handOff(kind);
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

  // The page can change height after everything was measured (lines breaking
  // anew once the font is in): measure again, or the end lies past the last
  // scroll position and the next page never opens.
  let height = document.body.offsetHeight;
  let timer = 0;
  new ResizeObserver(() => {
    if (going || Math.abs(document.body.offsetHeight - height) < 1) return;
    height = document.body.offsetHeight;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => ScrollTrigger.refresh(), 100);
  }).observe(document.body);

  // a click on the name goes straight there
  text.addEventListener('click', (e) => {
    if (!plainClick(e)) return;
    e.preventDefault();
    go('open');
  });
}
