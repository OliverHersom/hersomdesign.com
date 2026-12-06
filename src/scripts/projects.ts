/**
 * Recent Work scroll choreography (produx-style):
 * - title letters sharpen out of a blur as the heading scrolls in (scrubbed)
 * - each image wipes open from its bottom-left corner (scrubbed clip-path)
 *   while the image inside drifts at 1.15 scale (parallax)
 * - caption lines rise out of a mask once the image is mostly open
 * Hover smear lives in work-smear.ts.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion } from './motion';
import { initWorkSmear } from './work-smear';

export function initProjects(root: HTMLElement) {
  const reduce = prefersReducedMotion();
  const cards = [...root.querySelectorAll<HTMLElement>('[data-work-card]')];

  cards.forEach((card) => initWorkSmear(card));
  if (reduce) return;

  const radius = () => getComputedStyle(root).getPropertyValue('--work-radius').trim() || '32px';

  // ---- title ----
  const title = root.querySelector<HTMLElement>('[data-work-title]');
  const count = root.querySelector<HTMLElement>('[data-work-count]');

  document.fonts.ready.then(() => {
    if (title) {
      const split = SplitText.create(title, { type: 'chars', charsClass: 'work_char' });
      const tl = gsap.timeline({
        scrollTrigger: { trigger: root.querySelector('.work_head'), start: 'top 92%', end: 'top 45%', scrub: 0.6 },
      });
      tl.fromTo(
        split.chars,
        { filter: 'blur(18px)', opacity: 0, yPercent: 18 },
        { filter: 'blur(0px)', opacity: 1, yPercent: 0, ease: 'power2.out', stagger: { each: 0.06, from: 'center' } },
      );
      if (count)
        tl.fromTo(
          count,
          { filter: 'blur(10px)', opacity: 0, yPercent: 60 },
          { filter: 'blur(0px)', opacity: 1, yPercent: 0, ease: 'power2.out' },
          '>-0.35',
        );
    }

    // ---- captions ----
    cards.forEach((card) => {
      let played = false;
      const lines = card.querySelectorAll<HTMLElement>('[data-work-line]');
      const splits = [...lines].map((el) =>
        SplitText.create(el, {
          type: 'lines',
          mask: 'lines',
          linesClass: 'work_line',
          autoSplit: true,
          // runs again after a reflow re-split: keep the new lines in step
          onSplit: (self) => {
            gsap.set(self.lines, played ? { yPercent: 0, opacity: 1 } : { yPercent: 105, opacity: 0.1 });
          },
        }),
      );
      const all = () => splits.flatMap((s) => s.lines);
      ScrollTrigger.create({
        trigger: card.querySelector('.work_caption'),
        start: 'top 94%',
        once: true,
        onEnter: () => {
          played = true;
          gsap.to(all(), { yPercent: 0, opacity: 1, duration: 1.1, ease: 'hd.out', stagger: 0.07 });
        },
      });
    });
  });

  // ---- image wipe + parallax ----
  cards.forEach((card) => {
    const media = card.querySelector<HTMLElement>('[data-work-media]');
    const inner = card.querySelector<HTMLElement>('[data-work-inner]');
    if (!media || !inner) return;

    gsap.fromTo(
      media,
      { clipPath: () => `inset(100% 100% 0% 0% round ${radius()})` },
      {
        clipPath: () => `inset(0% 0% 0% 0% round ${radius()})`,
        ease: 'power2.out',
        scrollTrigger: { trigger: media, start: 'top 96%', end: 'top 30%', scrub: 0.4, invalidateOnRefresh: true },
      },
    );

    gsap.fromTo(
      inner,
      { scale: 1.15, yPercent: -6 },
      {
        scale: 1.15,
        yPercent: 6,
        ease: 'none',
        scrollTrigger: { trigger: media, start: 'top bottom', end: 'bottom top', scrub: true },
      },
    );
  });
}
