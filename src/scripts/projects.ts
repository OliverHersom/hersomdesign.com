/**
 * Recent Work scroll choreography (produx-style):
 * - title letters sharpen out of a blur as the heading scrolls in (scrubbed)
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
  const glass = createGlass({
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
  // case-transition.ts: the card eases flat before its picture is lifted out
  card.addEventListener('case:settle', () => glass?.settle());
  card.addEventListener('case:unsettle', () => afterArrival(() => glass?.unsettle()));
  // back from its case page (Base.astro's head; case-transition.ts when the
  // page comes back from the back/forward cache): the hero flies into this card
  const land = () => landCard(card, inner, img, () => glass?.unsettle());
  card.addEventListener('case:land', () => {
    glass?.settle(true);
    land();
  });
  if (document.documentElement.dataset.arrive === 'return' && card.dataset.caseCard === returnCard()) {
    glass?.settle(true);
    land();
  }
}

/** after landing, the picture eases from the whole image into the card's own
 *  zoom, parallax and mouse drift, s */
const LAND_EASE = 0.9;

/**
 * The hero flies back into `card`. The hero shows the whole image; the card
 * shows it zoomed in, shifted by its parallax and the mouse (transforms on
 * `inner`). So while the picture flies and lands, the image inside cancels
 * those out (the card shows the whole image too, as the plain <img>, the
 * glass canvas hidden); then it eases into them, and the glass takes over.
 */
function landCard(card: HTMLElement, inner: HTMLElement, img: HTMLImageElement, done: () => void) {
  card.classList.add('is-landing');
  const k = { v: 1 }; // how much of the card's transform is cancelled
  const counter = () => {
    const s = Number(gsap.getProperty(inner, 'scale')) || 1;
    const tx = Number(gsap.getProperty(inner, 'x')) || 0;
    const ty = (Number(gsap.getProperty(inner, 'y')) || 0) + ((Number(gsap.getProperty(inner, 'yPercent')) || 0) / 100) * inner.offsetHeight;
    const scale = 1 + (1 / s - 1) * k.v;
    img.style.transform = `scale(${scale}) translate(${-tx * k.v}px, ${-ty * k.v}px)`;
  };
  counter();
  gsap.ticker.add(counter);
  afterArrival(() => {
    gsap.to(k, {
      v: 0,
      duration: LAND_EASE,
      ease: 'power2.inOut',
      onComplete: () => {
        gsap.ticker.remove(counter);
        img.style.transform = '';
        card.classList.remove('is-landing');
        done();
      },
    });
  });
}

/** the card the case page was closed back into */
function returnCard() {
  try {
    return sessionStorage.getItem('hd-card');
  } catch {
    return null;
  }
}

/** run `fn` once the page's arrival transition is over (Base.astro removes
 *  `data-arrive` when it ends), or now if there is none */
function afterArrival(fn: () => void) {
  const html = document.documentElement;
  if (!html.dataset.arrive) return fn();
  const mo = new MutationObserver(() => {
    if (html.dataset.arrive) return;
    mo.disconnect();
    fn();
  });
  mo.observe(html, { attributes: true, attributeFilter: ['data-arrive'] });
}

/**
 * Card parallax (after orchestrated.nl): each card, caption and all, drifts
 * up past the scroll at its own speed: from `DRIFT` × screen height below
 * its place to as far above it while it crosses the screen. Small cards run
 * fast, large ones nearly with the page. Phones: `DRIFT_PHONE` of it.
 */
const DRIFT: Record<string, number> = { a: 0.03, b: 0.15, c: 0.05, d: 0.17, e: 0.06 };
const DRIFT_PHONE = 0.4;

/** the heading pins behind the projects above Projects.astro's 860px (checked on load) */
const pinnedLayout = () => window.matchMedia('(min-width: 861px)').matches;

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
    // (on phones both just stay as they are: heading above, button below)
    if (stage && titleA && titleB && cta && pinnedLayout())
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

    // pinned: shrinks behind the projects, turns into "Explore All", button appears.
    // Wide screens only: on phones the heading sits above the cards and the
    // button below them (Projects.astro), so nothing scrolls over the heading.
    if (stage && scaler && titleA && titleB && cta && pinnedLayout()) {
      const bChars = SplitText.create(titleB, { type: 'chars', charsClass: 'work_char' }).chars;

      // The title swap and the button play on their own time once the scroll
      // passes their point, and back when it returns: scrubbed, they stuck
      // in their end state on the way back up and the titles overlapped.
      const SWAP_AT = 0.64; // "Recent Work" -> "Explore All", of the timeline below
      const CTA_AT = 0.84; // the button

      // one after the other: "Recent Work" leaves, then "Explore All" comes in;
      // reversed on the way up, so the two are never on screen together
      const swap = gsap
        .timeline({ paused: true })
        .to(titleA, { filter: 'blur(16px)', opacity: 0, yPercent: -18, duration: 0.35, ease: 'power2.in' })
        .set(titleB, { autoAlpha: 1 })
        .fromTo(
          bChars,
          { filter: 'blur(16px)', opacity: 0, yPercent: 18 },
          {
            filter: 'blur(0px)',
            opacity: 1,
            yPercent: 0,
            duration: 0.5,
            ease: 'power2.out',
            stagger: { each: 0.025, from: 'center' },
            immediateRender: true,
          },
        );

      // xPercent keeps the CSS centring under GSAP
      const ctaHidden = { autoAlpha: 0, y: 24, filter: 'blur(8px)' };
      gsap.set(cta, { ...ctaHidden, xPercent: -50, x: 0 });

      let swapped = false;
      let ctaShown = false;
      let pinnedDuration = 1;
      // while "Explore All" holds the middle of the screen (swapped in, still
      // pinned), the backdrop swirls behind it (scene-backdrop.ts). It starts
      // once the last project has scrolled clear of the title by SWIRL_GAP.
      const SWIRL_GAP = 150; // px between the last card's bottom and the title's top
      const lastCard = cards[cards.length - 1];
      const clearOfCards = () => {
        if (!lastCard) return true;
        return titleB.getBoundingClientRect().top - lastCard.getBoundingClientRect().bottom >= SWIRL_GAP;
      };
      let swirling = false;
      const sync = (progress: number) => {
        const t = progress * pinnedDuration;
        const explore = t >= SWAP_AT;
        if (explore !== swapped) {
          swapped = explore;
          titleB.setAttribute('aria-hidden', String(!explore));
          if (explore) swap.timeScale(1).play();
          else swap.timeScale(1.4).reverse();
        }
        const swirl = explore && progress < 0.999 && clearOfCards();
        if (swirl !== swirling) {
          swirling = swirl;
          window.dispatchEvent(new CustomEvent('hd:explore-swirl', { detail: { active: swirl, el: titleB } }));
        }
        const show = t >= CTA_AT;
        if (show !== ctaShown) {
          ctaShown = show;
          gsap.to(
            cta,
            show
              ? // the filter is dropped once it lands: even blur(0px) on a parent cuts the
                // button's glass off from the page behind it (button-glass.ts)
                { autoAlpha: 1, y: 0, filter: 'blur(0px)', duration: 0.6, ease: 'power2.out', overwrite: true, clearProps: 'filter' }
              : { ...ctaHidden, duration: 0.35, ease: 'power2.in', overwrite: true },
          );
        }
      };

      const pinned = gsap.timeline({
        defaults: { immediateRender: false },
        scrollTrigger: {
          trigger: stage,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.6,
          onUpdate: (self) => sync(self.progress),
          onRefresh: (self) => sync(self.progress),
        },
      });
      pinned
        .fromTo(scaler, { scale: 1 }, { scale: END_SCALE, ease: 'power1.inOut', duration: 0.78 }, 0)
        .to({}, { duration: 0.1 }, CTA_AT) // the button's slot (sync)
        .to({}, { duration: 0.06 }); // short hold before the layer is released
      pinnedDuration = pinned.duration();
      sync(pinned.scrollTrigger?.progress ?? 0);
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
