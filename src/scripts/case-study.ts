/**
 * Case study page motion (components/case/CaseStudy.astro):
 * - [data-reveal] rises and fades in out of a soft blur as it scrolls into view
 * - [data-reveal-lines] the same, line by line; [data-reveal-line] a rule draws in
 * - [data-reveal-rows] a list comes in row by row: its line draws, then the
 *   label and the value rise out of a blur
 * - [data-text-wave] the first headline: the home page's colour wave (text-wave.ts)
 * - [data-reveal-words] big lines come in word by word
 * (the hero opens in CSS: CaseHero.astro)
 * - [data-reveal-media] big pictures (not videos) open from a slightly smaller, rounded frame,
 *   and every visual drifts a little inside its frame while scrolling
 *   (not on touch screens, where it would judder against the page)
 * - videos play only while on screen
 * With reduced motion everything is simply shown, and videos stay paused.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion, touchScroll } from './motion';
import { initTextWave } from './text-wave';

gsap.registerPlugin(ScrollTrigger, SplitText);

/** text comes in like the hero's: fast, out of a soft blur, with a long settle */
const SOFT = { opacity: 0, filter: 'blur(10px)', duration: 1, ease: 'expo.out' };

/** parallax: how far a visual drifts inside its frame to each side, % of its
 *  height (it is drawn 10% larger for this: keep below 5, CaseMedia.astro) */
const DRIFT = 4.9;

export function initCaseStudy() {
  const root = document.querySelector<HTMLElement>('[data-case]');
  if (!root) return;
  const reduced = prefersReducedMotion();

  // videos: play while visible
  const videos = root.querySelectorAll<HTMLVideoElement>('[data-case-video]');
  if (!reduced) {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const v = e.target as HTMLVideoElement;
          if (e.isIntersecting) v.play().catch(() => {});
          else v.pause();
        }
      },
      { threshold: 0.15 },
    );
    videos.forEach((v) => io.observe(v));
  } else {
    videos.forEach((v) => {
      v.removeAttribute('autoplay');
      v.pause();
      v.controls = true;
    });
  }

  if (reduced) return;

  root.querySelectorAll<HTMLElement>('[data-text-wave]').forEach((title) => initTextWave({ title }));

  // words first, so their lines are measured before anything moves
  root.querySelectorAll<HTMLElement>('[data-reveal-words]').forEach((el) => {
    const split = new SplitText(el, { type: 'words', wordsClass: 'case_word' });
    gsap.from(split.words, {
      yPercent: 60,
      opacity: 0,
      duration: 1,
      ease: 'power3.out',
      stagger: 0.035,
      scrollTrigger: { trigger: el, start: 'top 85%', once: true },
    });
  });

  root.querySelectorAll<HTMLElement>('[data-reveal]:not([data-reveal-words])').forEach((el) => {
    gsap.from(el, {
      ...SOFT,
      y: 24,
      clearProps: 'filter',
      scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    });
  });

  root.querySelectorAll<HTMLElement>('[data-reveal-lines]').forEach((el) => {
    // split again when the lines change (font loaded, resize)
    SplitText.create(el, {
      type: 'lines',
      autoSplit: true,
      onSplit: (split) => {
        // the lines are blocks of their own, without the indent (CaseStudy.astro): the first takes it over
        (split.lines[0] as HTMLElement).style.textIndent = getComputedStyle(el).textIndent;
        return gsap.from(split.lines, {
          ...SOFT,
          yPercent: 55,
          stagger: 0.08,
          clearProps: 'filter',
          scrollTrigger: { trigger: el, start: 'top 88%', once: true },
        });
      },
    });
  });

  root.querySelectorAll<HTMLElement>('[data-reveal-rows]').forEach((list) => {
    const rows = [...list.children] as HTMLElement[];
    const FROM = { opacity: 0, y: 22, filter: 'blur(8px)' };
    rows.forEach((row) => {
      gsap.set(row, { '--line': 0 });
      gsap.set(row.children, FROM);
    });
    // rows that come into view together follow one another; on a phone the
    // lower ones wait until they are reached
    ScrollTrigger.batch(rows, {
      start: 'top 92%',
      once: true,
      onEnter: (batch) => {
        const tl = gsap.timeline();
        (batch as HTMLElement[]).forEach((row, i) => {
          const at = i * 0.11;
          tl.to(row, { '--line': 1, duration: 1.3, ease: 'expo.inOut' }, at).to(
            row.children,
            { opacity: 1, y: 0, filter: 'blur(0px)', duration: 1.1, ease: 'expo.out', stagger: 0.09, clearProps: 'filter,transform' },
            at + 0.4,
          );
        });
      },
    });
  });

  root.querySelectorAll<HTMLElement>('[data-reveal-line]').forEach((el) => {
    gsap.from(el, { scaleX: 0, duration: 1.2, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 92%', once: true } });
  });

  // visuals open up from a slightly smaller frame
  root.querySelectorAll<HTMLElement>('[data-reveal-media]').forEach((el) => {
    gsap.from(el, {
      clipPath: 'inset(6% 4% 6% 4% round 24px)',
      duration: 1.4,
      ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 88%', once: true },
    });
  });

  // pairs: the two come in one after the other
  root.querySelectorAll<HTMLElement>('.case_pair').forEach((pair) => {
    gsap.from(pair.children, {
      y: 60,
      opacity: 0,
      duration: 1.2,
      ease: 'power3.out',
      stagger: 0.15,
      scrollTrigger: { trigger: pair, start: 'top 85%', once: true },
    });
  });

  // parallax: every visual moves a little slower than the page as it passes
  root.querySelectorAll<HTMLElement>('[data-case-media]').forEach((frame) => {
    if (touchScroll()) return;
    const inner = frame.querySelector('img, video');
    if (!inner) return;
    gsap.fromTo(
      inner,
      { yPercent: -DRIFT },
      {
        yPercent: DRIFT,
        ease: 'none',
        scrollTrigger: { trigger: frame, start: 'top bottom', end: 'bottom top', scrub: true },
      },
    );
  });

  // images load lazily: measure again once they have (`true`: not before the
  // scroll has stopped, measuring mid-scroll makes the page hitch)
  root.querySelectorAll('img').forEach((img) => {
    if (!img.complete) img.addEventListener('load', () => ScrollTrigger.refresh(true), { once: true });
  });
}
