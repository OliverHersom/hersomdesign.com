/**
 * Recent Work scroll choreography (produx-style):
 * - title letters sharpen out of a blur as the heading scrolls in (scrubbed)
 * - each image wipes open from its bottom-left corner (scrubbed clip-path)
 *   while the image inside drifts at 1.15 scale (parallax)
 * - caption lines rise out of a mask once the image is mostly open
 * Liquid glass + hover smear: glass.ts.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion } from './motion';
import { createGlass } from './glass';

/** mouse follow: how far the image drifts towards the cursor, px */
const FOLLOW_X = 14;
const FOLLOW_Y = 6; // little vertical room: the parallax already uses most of the overscan

/** liquid glass + hover smear over the project image (see glass.ts) */
function initWorkGlass(card: HTMLElement) {
  const media = card.querySelector<HTMLElement>('[data-work-media]');
  const inner = card.querySelector<HTMLElement>('[data-work-inner]');
  const img = card.querySelector<HTMLImageElement>('img');
  if (!media || !inner || !img) return;
  createGlass({
    host: media,
    // above the image, below the shade overlay
    mount: (canvas) => inner.after(canvas),
    source: () => img,
    box: () => inner,
    smear: card,
    observe: card,
  });
}

/** heading size once pinned at the end (the button's CSS position uses it too) */
const END_SCALE = 0.45;

/**
 * Hover focus (produx-style): hovering a project pushes everything else in the
 * section back: slightly smaller (shrinking towards the hovered card), half
 * transparent, blurred and darkened. Fine pointers and keyboard focus.
 */
function initFocus(root: HTMLElement, links: HTMLElement[], reduce: boolean) {
  const cards = links.map((l) => l.closest<HTMLElement>('.work_card') ?? l);
  const head = root.querySelector<HTMLElement>('[data-work-head]');
  const others = (active: HTMLElement) => [...cards.filter((c) => c !== active), ...(head ? [head] : [])];
  const BACK = reduce
    ? { opacity: 0.35 }
    : { scale: 0.98, opacity: 0.5, filter: 'blur(4px) brightness(0.4)' };
  const FRONT = reduce ? { opacity: 1 } : { scale: 1, opacity: 1, filter: 'blur(0px) brightness(1)' };
  // the hovered card steps forward a touch, around its own centre
  const LIFT = reduce ? FRONT : { ...FRONT, scale: 1.02, transformOrigin: '50% 50%' };

  let active: HTMLElement | null = null;
  let leaveTimer = 0;

  const focus = (card: HTMLElement) => {
    window.clearTimeout(leaveTimer);
    if (active === card) return;
    active = card;
    const a = card.getBoundingClientRect();
    const cx = a.left + a.width / 2;
    const cy = a.top + a.height / 2;
    // A card coming back from the shrunk state keeps its aimed origin until it
    // is full size again (re-aiming a scaled element makes it jump).
    const lift: gsap.TweenVars = { ...LIFT, duration: 0.6, ease: 'power3.out', overwrite: 'auto' };
    if (Math.abs(Number(gsap.getProperty(card, 'scale')) - 1) > 0.001) delete lift.transformOrigin;
    gsap.to(card, lift);
    others(card).forEach((el) => {
      const vars: gsap.TweenVars = { ...BACK, duration: 0.6, ease: 'power3.out', overwrite: 'auto' };
      // Cards shrink towards the hovered card. Only aim them while they are
      // still full size: moving the origin of a scaled element makes it jump.
      // The heading always shrinks around its own centre.
      if (el !== head && Number(gsap.getProperty(el, 'scale')) > 0.999) {
        const r = el.getBoundingClientRect();
        vars.transformOrigin = `${cx - r.left}px ${cy - r.top}px`;
      }
      gsap.to(el, vars);
    });
  };

  const release = () => {
    active = null;
    gsap.to([...cards, ...(head ? [head] : [])], {
      ...FRONT,
      duration: 0.7,
      ease: 'power3.out',
      overwrite: 'auto',
      clearProps: 'filter,transform,transformOrigin',
    });
  };

  // moving straight from one card to the next shouldn't flash everything back
  const soonRelease = () => {
    window.clearTimeout(leaveTimer);
    leaveTimer = window.setTimeout(release, 80);
  };

  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  links.forEach((link, i) => {
    const card = cards[i];
    if (fine) {
      link.addEventListener('pointerenter', () => focus(card));
      link.addEventListener('pointerleave', soonRelease);
    }
    link.addEventListener('focus', () => link.matches(':focus-visible') && focus(card));
    link.addEventListener('blur', soonRelease);
  });
}

export function initProjects(root: HTMLElement) {
  const reduce = prefersReducedMotion();
  const cards = [...root.querySelectorAll<HTMLElement>('[data-work-card]')];

  cards.forEach((card) => initWorkGlass(card));
  initFocus(root, cards, reduce);
  const stage = root.querySelector<HTMLElement>('[data-work-stage]');
  const scaler = root.querySelector<HTMLElement>('[data-work-scaler]');
  const titleA = root.querySelector<HTMLElement>('[data-work-title-a]');
  const titleB = root.querySelector<HTMLElement>('[data-work-title-b]');
  const cta = root.querySelector<HTMLElement>('[data-work-cta]');

  if (reduce) {
    // no motion: swap to "Explore All" + button near the end of the list
    if (stage && titleA && titleB && cta)
      ScrollTrigger.create({
        trigger: stage,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          const end = self.progress > 0.7;
          gsap.to(titleA, { autoAlpha: end ? 0 : 1, duration: 0.3, overwrite: 'auto' });
          gsap.to([titleB, cta], { autoAlpha: end ? 1 : 0, duration: 0.3, overwrite: 'auto' });
          titleB.setAttribute('aria-hidden', String(!end));
        },
      });
    return;
  }

  const radius = () => getComputedStyle(root).getPropertyValue('--work-radius').trim() || '32px';

  // ---- title ----
  const title = root.querySelector<HTMLElement>('[data-work-title]');
  const count = root.querySelector<HTMLElement>('[data-work-count]');

  document.fonts.ready.then(() => {
    if (title && stage) {
      // entry: letters sharpen while the heading rises to the middle of the screen
      const split = SplitText.create(title, { type: 'chars', charsClass: 'work_char' });
      const tl = gsap.timeline({
        scrollTrigger: { trigger: stage, start: 'top 55%', end: 'top 5%', scrub: 0.6 },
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

    // pinned: shrinks behind the projects, turns into "Explore All", button appears
    if (stage && scaler && titleA && titleB && cta) {
      const bChars = SplitText.create(titleB, { type: 'chars', charsClass: 'work_char' }).chars;
      const pinned = gsap.timeline({
        defaults: { immediateRender: false },
        scrollTrigger: {
          trigger: stage,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.6,
          onToggle: (self) => titleB.setAttribute('aria-hidden', String(self.progress < 0.8)),
          onUpdate: (self) => titleB.setAttribute('aria-hidden', String(self.progress < 0.8)),
        },
      });
      pinned
        .fromTo(scaler, { scale: 1 }, { scale: END_SCALE, ease: 'power1.inOut', duration: 0.78 }, 0)
        .fromTo(
          titleA,
          { filter: 'blur(0px)', opacity: 1, yPercent: 0 },
          { filter: 'blur(16px)', opacity: 0, yPercent: -18, ease: 'power2.in', duration: 0.14 },
          0.6,
        )
        .set(titleB, { autoAlpha: 1 }, 0.68)
        .fromTo(
          bChars,
          { filter: 'blur(16px)', opacity: 0, yPercent: 18 },
          {
            filter: 'blur(0px)',
            opacity: 1,
            yPercent: 0,
            ease: 'power2.out',
            duration: 0.12,
            stagger: { each: 0.012, from: 'center' },
          },
          0.68,
        )
        .fromTo(
          cta,
          { autoAlpha: 0, y: 24, filter: 'blur(8px)' },
          { autoAlpha: 1, y: 0, filter: 'blur(0px)', ease: 'power2.out', duration: 0.1 },
          0.84,
        )
        .to({}, { duration: 0.06 }); // short hold before the layer is released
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
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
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

    // mouse follow: the image drifts a little towards the cursor inside its
    // frame (x/y compose with the parallax's yPercent; the glass rim stays put)
    if (fine) {
      const toX = gsap.quickTo(inner, 'x', { duration: 0.9, ease: 'power3.out' });
      const toY = gsap.quickTo(inner, 'y', { duration: 0.9, ease: 'power3.out' });
      media.addEventListener(
        'pointermove',
        (e) => {
          const r = media.getBoundingClientRect();
          toX(((e.clientX - r.left) / r.width - 0.5) * 2 * FOLLOW_X);
          toY(((e.clientY - r.top) / r.height - 0.5) * 2 * FOLLOW_Y);
        },
        { passive: true },
      );
      media.addEventListener('pointerleave', () => {
        toX(0);
        toY(0);
      });
    }
  });
}
