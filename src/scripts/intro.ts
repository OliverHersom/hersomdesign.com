/**
 * Intro section.
 *
 * Heading = Text Fill Wave (Annnimate) + the indent move from Paragraph Indent:
 *  - lines are split on the FINAL layout (an inline spacer holds the indent
 *    open), so line breaks never change; the spacer is then swapped for an
 *    equal margin on line 1 so its box hugs the glyphs, and line 1 is parked
 *    at x = -indent (flush
 *    left). It slides to its indent while "Mission" fades into the gap.
 *  - each line carries a background-clip:text gradient; only --tfw-fill is
 *    tweened, sweeping faded white -> accent colours -> solid white, so the
 *    slow end of the ease lands on the letters.
 *
 * Foot = divider draws left to right, paragraph lines rise through masks,
 * button follows.
 *
 * SplitText autoSplit re-splits on width changes (resize, fonts) and
 * onSplit rebuilds the matching timeline, so line breaks are always right.
 * Config lives in the data-anm-* attributes on the section.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion } from './motion';

const FILL_EASE = 'expo.out';
const SLIDE_EASE = 'hd.inOut';
// The indent opens once the first line's fill has visibly arrived.
const SLIDE_AT = 0.45;
// Label appears once the line has cleared most of the gap.
const LABEL_AT = 0.5;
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

  /* ---------- config (data-anm-*) ---------- */
  const d = root.dataset;
  const duration = parseFloat(d.anmDuration ?? '2.5');
  const angle = parseFloat(d.anmAngle ?? '97');
  const waveWidth = parseFloat(d.anmWaveWidth ?? '8');
  const waveGap = parseFloat(d.anmWaveGap ?? '10');
  const lag = parseFloat(d.anmStagger ?? '0.35');
  const accents = (d.anmColorAccent ?? '#c22deb').split(',').map((c) => c.trim()).filter(Boolean);
  const start = d.anmStart ?? 'top 72%';
  const slideDuration = parseFloat(d.anmSlideDuration ?? '0.9');

  root.style.setProperty('--tfw-from', d.anmColorFrom ?? 'rgba(255,255,255,0.16)');
  root.style.setProperty('--tfw-to', d.anmColorTo ?? '#ffffff');

  const SPACING = waveWidth + waveGap;
  const TRAIN = (accents.length - 1) * SPACING;
  const FILL_START = -waveWidth * 2;
  const FILL_END = 100 + TRAIN + waveWidth + 3;

  const gradient = (() => {
    const stops = ['var(--tfw-to) 0%', `var(--tfw-to) calc((var(--tfw-fill) - ${TRAIN + waveWidth}) * 1%)`];
    for (let i = accents.length - 1; i >= 0; i--) {
      stops.push(`${accents[i]} calc((var(--tfw-fill) - ${i * SPACING}) * 1%)`);
    }
    stops.push(`var(--tfw-from) calc((var(--tfw-fill) + ${waveWidth}) * 1%)`, 'var(--tfw-from) 100%');
    return `linear-gradient(${angle}deg, ${stops.join(', ')})`;
  })();

  const reduce = prefersReducedMotion();
  let headTl: gsap.core.Timeline | null = null;
  let footTl: gsap.core.Timeline | null = null;
  let headPlayed = false;
  let footPlayed = false;

  /* ---------- heading ---------- */
  function buildHead(lines: HTMLElement[]) {
    const fontSize = parseFloat(getComputedStyle(title!).fontSize);
    // Lines were split with the spacer in line 1 (final layout). Swap it for
    // an equal margin so line 1's box, and its gradient, hug the glyphs.
    const spacer = lines[0].querySelector<HTMLElement>('[data-intro-indent]');
    const indent = spacer?.offsetWidth ?? 0;
    spacer?.remove();
    lines[0].style.marginLeft = `${indent - 0.08 * fontSize}px`;
    lines.forEach((line) => {
      line.style.backgroundImage = gradient;
      line.style.setProperty('--tfw-fill', String(FILL_START));
    });

    const tl = gsap.timeline({ paused: true });
    lines.forEach((line, i) => {
      tl.fromTo(line, { '--tfw-fill': FILL_START }, { '--tfw-fill': FILL_END, duration, ease: FILL_EASE }, i * lag);
    });
    if (indent > 0) {
      tl.fromTo(lines[0], { x: -indent }, { x: 0, duration: slideDuration, ease: SLIDE_EASE }, SLIDE_AT).fromTo(
        label,
        { autoAlpha: 0, x: -12 },
        { autoAlpha: LABEL_OPACITY, x: 0, duration: slideDuration * 0.8, ease: 'hd.out' },
        SLIDE_AT + slideDuration * LABEL_AT,
      );
    } else {
      tl.fromTo(label, { autoAlpha: 0, x: -12 }, { autoAlpha: LABEL_OPACITY, x: 0, duration: 0.8, ease: 'hd.out' }, 0);
    }
    tl.progress(0); // render the parked state now

    if (reduce) tl.progress(1);
    else if (headPlayed) tl.play(); // SplitText restores its time; keep it running
    headTl = tl;
    return tl; // SplitText keeps this tween's progress across re-splits
  }

  /* ---------- foot ---------- */
  function buildFoot(pLines: HTMLElement[]) {
    const tl = gsap
      .timeline({ paused: true, defaults: { ease: 'hd.out' } })
      .fromTo(rule, { scaleX: 0 }, { scaleX: 1, duration: 1.6, ease: SLIDE_EASE }, 0)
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
    SplitText.create(title, {
      type: 'lines',
      linesClass: 'tfw_line',
      autoSplit: true,
      onSplit: (self) => buildHead(self.lines as HTMLElement[]),
    });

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

    // The triggers outlive re-splits: they always play the current timeline.
    ScrollTrigger.create({
      trigger: head,
      start,
      once: true,
      onEnter: () => ((headPlayed = true), headTl?.play()),
    });
    ScrollTrigger.create({
      trigger: rule,
      start: 'top 88%',
      once: true,
      onEnter: () => ((footPlayed = true), footTl?.play()),
    });
  });
}
