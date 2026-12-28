/**
 * Intro section.
 *
 * Heading = the text wave (text-wave.ts), its label fading into the indent.
 *
 * Foot = divider draws left to right, paragraph lines rise through masks,
 * button follows.
 *
 * SplitText autoSplit re-splits on width changes (resize, fonts) and
 * onSplit rebuilds the matching timeline, so line breaks are always right.
 * Config lives in the data-anm-* attributes on the section.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion } from './motion';
import { initTextWave } from './text-wave';

const RULE_EASE = 'hd.inOut';
// The "Mission" label's resting opacity (matches .intro_label in Intro.astro).
const LABEL_OPACITY = 0.4;
// Parallax: the section drifts from this far below its place to this far
// above it while it crosses the screen, so it runs a little faster than the
// scroll and floats over the fixed canvas behind it.
const PARALLAX_VH = 8;

export function initIntro(root: HTMLElement) {
  const head = root.querySelector<HTMLElement>('.intro_head');
  const title = root.querySelector<HTMLElement>('[data-anm-tfw-headline]');
  const label = root.querySelector<HTMLElement>('[data-intro-label]');
  const rule = root.querySelector<HTMLElement>('[data-intro-rule]');
  const text = root.querySelector<HTMLElement>('[data-intro-text]');
  const cta = root.querySelector<HTMLElement>('[data-intro-cta]');
  if (!head || !title || !label || !rule || !text || !cta) return;

  initTextWave({ title, trigger: head, config: root, label: { el: label, opacity: LABEL_OPACITY } });

  const reduce = prefersReducedMotion();
  let footTl: gsap.core.Timeline | null = null;
  let footPlayed = false;

  /* ---------- foot ---------- */
  function buildFoot(pLines: HTMLElement[]) {
    const tl = gsap
      .timeline({ paused: true, defaults: { ease: 'hd.out' } })
      .fromTo(rule, { scaleX: 0 }, { scaleX: 1, duration: 1.6, ease: RULE_EASE }, 0)
      .fromTo(pLines, { yPercent: 110 }, { yPercent: 0, duration: 1.1, stagger: 0.08 }, 0.35)
      .fromTo(cta, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 1 }, 0.6);
    tl.progress(0);

    if (reduce) tl.progress(1);
    else if (footPlayed) tl.play();
    footTl = tl;
    return tl;
  }

  // SplitText must measure the real font, so split after fonts are in.
  document.fonts.ready.then(() => {
    SplitText.create(text, {
      type: 'lines',
      mask: 'lines',
      linesClass: 'intro_pline',
      autoSplit: true,
      onSplit: (self) => buildFoot(self.lines as HTMLElement[]),
    });

    if (reduce) return;

    // Parallax over the canvas: the whole section, scrubbed to the scroll.
    gsap.fromTo(
      root,
      { y: () => (window.innerHeight * PARALLAX_VH) / 100 },
      {
        y: () => (-window.innerHeight * PARALLAX_VH) / 100,
        ease: 'none',
        scrollTrigger: { trigger: root, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
      },
    );

    // The trigger outlives re-splits: it always plays the current timeline.
    ScrollTrigger.create({
      trigger: rule,
      start: 'top 88%',
      once: true,
      onEnter: () => ((footPlayed = true), footTl?.play()),
    });
  });
}
