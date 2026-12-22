/**
 * Case study page motion (components/case/CaseStudy.astro):
 * - [data-reveal] text rises and fades in as it scrolls into view
 * - [data-reveal-words] big lines come in word by word
 * - [data-reveal-media] visuals open from a slightly smaller, rounded frame,
 *   and every visual drifts a little inside its frame while scrolling
 *   (not on touch screens, where it would judder against the page)
 * - videos play only while on screen
 * With reduced motion everything is simply shown, and videos stay paused.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion, touchScroll } from './motion';

gsap.registerPlugin(ScrollTrigger, SplitText);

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
      y: 28,
      opacity: 0,
      duration: 1,
      ease: 'power3.out',
      scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    });
  });

  // visuals open up from a slightly smaller frame
  // arriving from the home page card, the hero is already in place (the card
  // flew into it, case-transition.ts): don't open it a second time
  const arrived = document.documentElement.dataset.arrive === 'card';
  root.querySelectorAll<HTMLElement>('[data-reveal-media]').forEach((el) => {
    if (arrived && el.classList.contains('case_hero-media')) return;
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

  // every visual drifts a little inside its frame as it passes
  root.querySelectorAll<HTMLElement>('[data-case-media]').forEach((frame) => {
    if (touchScroll()) return;
    const inner = frame.querySelector('img, video');
    if (!inner) return;
    gsap.fromTo(
      inner,
      { yPercent: -3 },
      {
        yPercent: 3,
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
