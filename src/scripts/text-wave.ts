/**
 * A big heading's entrance, on the home page (intro.ts) and the case pages
 * (case-study.ts): Text Fill Wave (Annnimate) + the indent move from
 * Paragraph Indent.
 *  - lines are split on the FINAL layout (an inline spacer, [data-wave-indent],
 *    holds the indent open), so line breaks never change; the spacer is then
 *    swapped for an equal margin on line 1 so its box hugs the glyphs, and
 *    line 1 is parked at x = -indent (flush left). It slides to its indent
 *    while the label, if there is one, fades into the gap.
 *  - each line carries a background-clip:text gradient (.tfw_line in
 *    global.css); only --tfw-fill is tweened, sweeping faded white -> accent
 *    colours -> solid white, so the slow end of the ease lands on the letters.
 *
 * SplitText autoSplit re-splits on width changes (resize, fonts) and onSplit
 * rebuilds the timeline, so line breaks are always right. The look can be
 * tuned with data-anm-* attributes on `config`.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion } from './motion';

const FILL_EASE = 'expo.out';
const SLIDE_EASE = 'hd.inOut';
// The indent opens once the first line's fill has visibly arrived.
const SLIDE_AT = 0.45;
// Label appears once the line has cleared most of the gap.
const LABEL_AT = 0.5;

interface Options {
  title: HTMLElement;
  /** plays when this comes into view (default: the title) */
  trigger?: HTMLElement;
  /** the element with the data-anm-* attributes (default: the title) */
  config?: HTMLElement;
  /** fades into the indent's gap, to this opacity */
  label?: { el: HTMLElement; opacity: number };
}

export function initTextWave({ title, trigger = title, config = title, label }: Options) {
  const d = config.dataset;
  const duration = parseFloat(d.anmDuration ?? '2.5');
  const angle = parseFloat(d.anmAngle ?? '97');
  const waveWidth = parseFloat(d.anmWaveWidth ?? '8');
  const waveGap = parseFloat(d.anmWaveGap ?? '10');
  const lag = parseFloat(d.anmStagger ?? '0.35');
  const accents = (d.anmColorAccent ?? '#c22deb, #214ff0').split(',').map((c) => c.trim()).filter(Boolean);
  const start = d.anmStart ?? 'top 72%';
  const slideDuration = parseFloat(d.anmSlideDuration ?? '0.9');

  config.style.setProperty('--tfw-from', d.anmColorFrom ?? 'rgba(255, 255, 255, 0.16)');
  config.style.setProperty('--tfw-to', d.anmColorTo ?? '#ffffff');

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
  let timeline: gsap.core.Timeline | null = null;
  let played = false;

  function build(lines: HTMLElement[]) {
    const fontSize = parseFloat(getComputedStyle(title).fontSize);
    // Lines were split with the spacer in line 1 (final layout). Swap it for
    // an equal margin so line 1's box, and its gradient, hug the glyphs.
    const spacer = lines[0].querySelector<HTMLElement>('[data-wave-indent]');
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
    if (indent > 0) tl.fromTo(lines[0], { x: -indent }, { x: 0, duration: slideDuration, ease: SLIDE_EASE }, SLIDE_AT);
    if (label) {
      tl.fromTo(
        label.el,
        { autoAlpha: 0, x: -12 },
        { autoAlpha: label.opacity, x: 0, duration: indent > 0 ? slideDuration * 0.8 : 0.8, ease: 'hd.out' },
        indent > 0 ? SLIDE_AT + slideDuration * LABEL_AT : 0,
      );
    }
    tl.progress(0); // render the parked state now

    if (reduce) tl.progress(1);
    else if (played) tl.play(); // SplitText restores its time; keep it running
    timeline = tl;
    return tl; // SplitText keeps this tween's progress across re-splits
  }

  // SplitText must measure the real font, so split after fonts are in.
  document.fonts.ready.then(() => {
    SplitText.create(title, {
      type: 'lines',
      linesClass: 'tfw_line',
      autoSplit: true,
      onSplit: (self) => build(self.lines as HTMLElement[]),
    });
    if (reduce) return;
    // The trigger outlives re-splits: it always plays the current timeline.
    ScrollTrigger.create({
      trigger,
      start,
      once: true,
      onEnter: () => ((played = true), timeline?.play()),
    });
  });
}
