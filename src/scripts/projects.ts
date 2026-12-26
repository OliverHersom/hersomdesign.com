/**
 * Recent Work scroll choreography (produx-style):
 * - title letters sharpen out of a blur as the heading scrolls in (scrubbed),
 *   while it holds the middle of the screen; it then leaves above the cards
 * - "Explore All" and its button fade in once the last card is past them
 * - the image inside drifts at 1.15 scale (parallax); as a card comes up over
 *   the screen's bottom it bends and splits into colour (glass.ts, lens)
 * - caption lines rise out of a mask as the card comes in
 * Liquid glass + hover smear: glass.ts.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion } from './motion';
import { createGlass } from './glass';

/** mouse follow: how far the image drifts towards the cursor, px */
const FOLLOW_X = 14;
const FOLLOW_Y = 6; // little vertical room: the parallax already uses most of the overscan

/** liquid glass + hover smear over the project image (see glass.ts). The
 *  canvas sits in a box a little larger than the card (`[data-work-bleed]`),
 *  so the wave at the screen's bottom can swell the card past its edges. */
function initWorkGlass(card: HTMLElement) {
  const media = card.querySelector<HTMLElement>('[data-work-media]');
  const bleed = card.querySelector<HTMLElement>('[data-work-bleed]');
  const inner = card.querySelector<HTMLElement>('[data-work-inner]');
  const img = card.querySelector<HTMLImageElement>('img');
  if (!media || !bleed || !inner || !img) return;
  createGlass({
    host: bleed,
    mount: (canvas) => bleed.append(canvas),
    source: () => img,
    box: () => inner,
    // the card itself, inside the bleed box
    shape: () => {
      const b = bleed.getBoundingClientRect();
      const m = media.getBoundingClientRect();
      const scale = b.width / Math.max(1, bleed.offsetWidth);
      const radius = parseFloat(getComputedStyle(media).borderTopLeftRadius) || 0;
      return {
        inset: [
          (m.top - b.top) / scale,
          (b.right - m.right) / scale,
          (b.bottom - m.bottom) / scale,
          (m.left - b.left) / scale,
        ],
        radius,
        scale,
      };
    },
    smear: card,
    observe: card,
    // swells and splits into colour while passing the screen's bottom;
    // the rim's refraction only while hovered
    lens: {},
    glassOnHover: true,
    // warm and cool light washing over the bends, like holographic foil
    sheen: true,
  });
}

/**
 * Card parallax (after orchestrated.nl): each card, caption and all, drifts
 * up past the scroll at its own speed: from `DRIFT` × screen height below
 * its place to as far above it while it crosses the screen. Small cards run
 * fast, large ones nearly with the page. Phones: `DRIFT_PHONE` of it.
 */
const DRIFT: Record<string, number> = { a: 0.03, b: 0.15, c: 0.05, d: 0.17, e: 0.06 };
const DRIFT_PHONE = 0.4;

/** the headings pin above Projects.astro's 860px (checked on load) */
const pinnedLayout = () => window.matchMedia('(min-width: 861px)').matches;

/** "Recent Work" starts this much larger (phones: less, it fills the width) */
const TITLE_FROM = 1.4;
const TITLE_FROM_PHONE = 1.1;

/** "Explore All" shows once the last card's bottom is this far above it, px */
const END_GAP = 80;

/**
 * Hover focus (produx-style): hovering a project pushes everything else in the
 * section back: slightly smaller (shrinking towards the hovered card), half
 * transparent, blurred and darkened. Fine pointers and keyboard focus.
 */
function initFocus(root: HTMLElement, links: HTMLElement[], reduce: boolean) {
  const cards = links.map((l) => l.closest<HTMLElement>('.work_card') ?? l);
  const heads = [...root.querySelectorAll<HTMLElement>('[data-work-head]')];
  const others = (active: HTMLElement) => [...cards.filter((c) => c !== active), ...heads];
  const BACK = reduce
    ? { opacity: 0.35 }
    : { scale: 0.98, opacity: 0.5, filter: 'blur(4px) brightness(0.4)' };
  const FRONT = reduce ? { opacity: 1 } : { scale: 1, opacity: 1, filter: 'blur(0px) brightness(1)' };
  // the hovered card steps forward a touch, around its own centre
  const LIFT = reduce ? FRONT : { ...FRONT, scale: 1.02, transformOrigin: '50% 50%' };

  let active: HTMLElement | null = null;
  let leaveTimer = 0;

  // After a release the filter is cleared to `none`, and tweening from `none`
  // starts brightness at 0: every card flashed black on the next hover. Give
  // them the neutral filter first, so the tween starts from full brightness.
  const NEUTRAL = 'blur(0px) brightness(1)';
  const primeFilter = (els: HTMLElement[]) => {
    if (reduce) return;
    els.forEach((el) => {
      if (getComputedStyle(el).filter === 'none') gsap.set(el, { filter: NEUTRAL });
    });
  };

  const focus = (card: HTMLElement) => {
    window.clearTimeout(leaveTimer);
    leaveTimer = 0;
    if (active === card) return;
    active = card;
    primeFilter([card, ...others(card)]);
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
      // The headings always shrink around their own centre.
      if (!heads.includes(el) && Number(gsap.getProperty(el, 'scale')) > 0.999) {
        const r = el.getBoundingClientRect();
        vars.transformOrigin = `${cx - r.left}px ${cy - r.top}px`;
      }
      gsap.to(el, vars);
    });
  };

  const release = () => {
    leaveTimer = 0;
    active = null;
    gsap.to([...cards, ...heads], {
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
  if (!fine) return;

  // Cards scroll away under a still mouse, and not every browser says so
  // until the mouse moves again (Safari): look what is under it ourselves.
  let mouse: { x: number; y: number } | null = null;
  let queued = false;
  const look = () => {
    queued = false;
    if (!mouse) return;
    const at = document.elementFromPoint(mouse.x, mouse.y);
    const i = links.findIndex((l) => l.contains(at));
    if (i >= 0) focus(cards[i]);
    // a card reached with the keyboard keeps its focus while the page scrolls
    else if (active && !leaveTimer && !active.querySelector(':focus-visible')) soonRelease();
  };
  window.addEventListener('pointermove', (e) => (mouse = { x: e.clientX, y: e.clientY }), { passive: true });
  document.documentElement.addEventListener('pointerleave', () => (mouse = null));
  window.addEventListener(
    'scroll',
    () => {
      // only while the section is around: a card is active, or one is in view
      if (queued || !mouse) return;
      const r = root.getBoundingClientRect();
      if (!active && (r.bottom < 0 || r.top > window.innerHeight)) return;
      queued = true;
      requestAnimationFrame(look);
    },
    { passive: true },
  );
}

export function initProjects(root: HTMLElement) {
  const reduce = prefersReducedMotion();
  const cards = [...root.querySelectorAll<HTMLElement>('[data-work-card]')];

  cards.forEach((card) => initWorkGlass(card));
  initFocus(root, cards, reduce);
  const stage = root.querySelector<HTMLElement>('[data-work-stage]');
  const titleB = root.querySelector<HTMLElement>('[data-work-title-b]');
  const cta = root.querySelector<HTMLElement>('[data-work-cta]');
  const lastCard = cards[cards.length - 1];
  /** the last project has scrolled clear of "Explore All" */
  const pastCards = () =>
    !!titleB &&
    (!lastCard || titleB.getBoundingClientRect().top - lastCard.getBoundingClientRect().bottom >= END_GAP);

  if (reduce) {
    // no motion: "Explore All" and the button just show at the end of the list
    // (on phones the button is always there, below the cards)
    if (stage && titleB && cta && pinnedLayout()) {
      const sync = () => {
        const end = pastCards();
        gsap.to([titleB, cta], { autoAlpha: end ? 1 : 0, duration: 0.3, overwrite: 'auto' });
        titleB.setAttribute('aria-hidden', String(!end));
      };
      ScrollTrigger.create({ trigger: stage, start: 'top top', end: 'bottom bottom', onUpdate: sync, onRefresh: sync });
    }
    return;
  }

  // ---- title ----
  const title = root.querySelector<HTMLElement>('[data-work-title]');
  const count = root.querySelector<HTMLElement>('[data-work-count]');

  document.fonts.ready.then(() => {
    if (title && stage) {
      // entry: letters sharpen while the heading rises to the middle of the
      // screen and holds there (.work_intro); the last ones land just before
      // it moves on. Phones: while it rises through the screen.
      const hold = () => Math.max(0, (root.querySelector<HTMLElement>('.work_intro')?.offsetHeight ?? 0) - window.innerHeight);
      const split = SplitText.create(title, { type: 'chars', charsClass: 'work_char' });
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: stage,
          start: pinnedLayout() ? 'top 55%' : 'top 85%',
          end: () => (pinnedLayout() ? `top+=${hold() * 0.85} top` : 'top 15%'),
          scrub: 0.6,
        },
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
      // meanwhile the whole heading settles from a little larger to its size
      // (on its frame: the hover focus scales the heading itself)
      const frame = root.querySelector<HTMLElement>('.work_hold');
      if (frame)
        tl.fromTo(
          frame,
          { scale: pinnedLayout() ? TITLE_FROM : TITLE_FROM_PHONE },
          { scale: 1, ease: 'none', duration: tl.duration() },
          0,
        );
    }

    // the end: "Explore All" and the button come in on their own time once the
    // last project has scrolled past, and leave again on the way back up.
    // Wide screens only: phones have just the button, below the cards.
    if (stage && titleB && cta && pinnedLayout()) {
      const chars = SplitText.create(titleB, { type: 'chars', charsClass: 'work_char' }).chars;
      gsap.set(titleB, { autoAlpha: 1 });
      const title = gsap.timeline({ paused: true }).fromTo(
        chars,
        { filter: 'blur(16px)', opacity: 0, yPercent: 18 },
        {
          filter: 'blur(0px)',
          opacity: 1,
          yPercent: 0,
          duration: 0.7,
          ease: 'power2.out',
          stagger: { each: 0.035, from: 'center' },
          immediateRender: true,
        },
      );

      // xPercent keeps the CSS centring under GSAP
      const ctaHidden = { autoAlpha: 0, y: 24, filter: 'blur(8px)' };
      gsap.set(cta, { ...ctaHidden, xPercent: -50, x: 0 });

      let shown = false;
      let swirling = false;
      const swirlTo = (on: boolean) => {
        if (on === swirling) return;
        swirling = on;
        window.dispatchEvent(new CustomEvent('hd:explore-swirl', { detail: { active: on, el: titleB } }));
      };
      const sync = (progress: number) => {
        const show = pastCards();
        if (show !== shown) {
          shown = show;
          titleB.setAttribute('aria-hidden', String(!show));
          if (show) swirlTo(true); // also after a jump past the pinned stretch
          if (show) title.timeScale(1).play();
          else title.timeScale(2).reverse();
          gsap.to(
            cta,
            show
              ? // the filter is dropped once it lands: even blur(0px) on a parent cuts the
                // button's glass off from the page behind it (button-glass.ts)
                { autoAlpha: 1, y: 0, filter: 'blur(0px)', duration: 0.6, delay: 0.35, ease: 'power2.out', overwrite: true, clearProps: 'filter' }
              : { ...ctaHidden, duration: 0.35, ease: 'power2.in', overwrite: true },
          );
        }
        // while it holds the middle of the screen, the backdrop swirls behind
        // it (scene-backdrop.ts, explore-scene.ts)
        swirlTo(show && progress < 0.999);
      };
      ScrollTrigger.create({
        trigger: stage,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => sync(self.progress),
        onRefresh: (self) => sync(self.progress),
      });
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

  // ---- card parallax: each card at its own speed ----
  cards.forEach((card) => {
    const slot = card.closest<HTMLElement>('.work_card');
    const key = [...(slot?.classList ?? [])].find((c) => c.startsWith('work_card--'))?.slice(11) ?? '';
    const drift = DRIFT[key] ?? 0;
    if (!slot || !drift) return;
    const amount = () => drift * window.innerHeight * (pinnedLayout() ? 1 : DRIFT_PHONE);
    gsap.fromTo(
      card,
      { y: () => amount() },
      {
        y: () => -amount(),
        ease: 'none',
        // the slot doesn't move, so the card's own drift can't feed back
        scrollTrigger: { trigger: slot, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
      },
    );
  });

  // ---- parallax ----
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  cards.forEach((card) => {
    const media = card.querySelector<HTMLElement>('[data-work-media]');
    const inner = card.querySelector<HTMLElement>('[data-work-inner]');
    if (!media || !inner) return;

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
