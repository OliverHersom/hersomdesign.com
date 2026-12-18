/**
 * Services (components/Services.astro).
 *
 * The intro: the heading's letters sharpen out of a blur from its centre as
 * it scrolls up (scrubbed); once it is in, the paragraph's lines and the
 * button rise in.
 *
 * The wheel, after Annnimate's "Project Wheel": the services sit on the rim
 * of a big wheel at the left of a sticky stage, and the page's scroll turns
 * it. Every service gets a short stretch of scroll and the wheel always
 * heads for the nearest one, so it keeps turning while you scroll and is
 * resting on a title when you stop. The title on the centre line lights up
 * and swaps the picture on the right; the others fade and shrink the
 * further they sit from it. The wheel can be grabbed and thrown with the
 * mouse (it lands on a whole title), and a click on a title turns to it.
 * Reduced motion: the titles rest on the arc, a click or focus picks one.
 */
import { gsap, ScrollTrigger, SplitText, prefersReducedMotion, getLenis } from './motion';
import { InertiaPlugin } from 'gsap/InertiaPlugin';

gsap.registerPlugin(InertiaPlugin);

const WHEEL = {
  radius: 1, // the wheel's radius, x the stage height
  step: 6, // degrees between titles
  smooth: 0.55, // s: how long the wheel glides onto a title (on top of the page's smooth scroll)
  length: 14, // scroll per title, % of the screen height
  dim: 0.25, // opacity of the titles away from the centre line
  dimScale: 0.85, // and their size
  edgeScale: 0.75, // size at the top and bottom edge
  stillSpan: 0.6, // reduced motion: the share of the half-height the list fills
  swap: 0.38, // s, the picture's crossfade
  zoom: 1.06, // the incoming picture settles from this scale
};

const RAD = Math.PI / 180;
const DRAG_THRESHOLD = 3; // px before a press counts as a drag
const THROW = { resistance: 10, duration: { min: 0.4, max: 1.8 } };

export function initServices(root: HTMLElement) {
  initIntro(root);
  const wheel = root.querySelector<HTMLElement>('[data-sv-wheel]');
  if (wheel) initWheel(wheel);
}

// ---- 1. the intro ----
function initIntro(root: HTMLElement) {
  if (prefersReducedMotion()) return;
  document.fonts.ready.then(() => {
    const title = root.querySelector<HTMLElement>('[data-sv-title]');
    const intro = title?.parentElement;
    if (title && intro) {
      const chars = SplitText.create(title, { type: 'words,chars', charsClass: 'sv_char' }).chars;
      gsap
        .timeline({ scrollTrigger: { trigger: intro, start: 'top 85%', end: 'bottom 70%', scrub: 0.6 } })
        .fromTo(
          chars,
          { filter: 'blur(22px)', opacity: 0, yPercent: 30 },
          { filter: 'blur(0px)', opacity: 1, yPercent: 0, ease: 'power2.out', stagger: { each: 0.05, from: 'center' } },
        );
    }

    const text = root.querySelector<HTMLElement>('.sv_text');
    const cta = root.querySelector<HTMLElement>('.sv_cta');
    const lines = text ? SplitText.create(text, { type: 'lines', linesClass: 'sv_tline' }).lines : [];
    const rest = [...lines, ...(cta ? [cta] : [])];
    if (rest.length)
      gsap.fromTo(
        rest,
        { autoAlpha: 0, y: 24, filter: 'blur(10px)' },
        {
          autoAlpha: 1,
          y: 0,
          filter: 'blur(0px)',
          ease: 'hd.out',
          duration: 1.1,
          stagger: 0.12,
          clearProps: 'filter',
          scrollTrigger: { trigger: text ?? cta!, start: 'top 85%', toggleActions: 'play none none reverse' },
        },
      );
  });
}

// ---- 2. the wheel ----
function initWheel(root: HTMLElement) {
  const list = root.querySelector<HTMLElement>('[data-sv-list]');
  const panel = root.querySelector<HTMLElement>('[data-sv-panel]');
  if (!list || !panel) return;
  const items = [...list.children] as HTMLElement[];
  if (items.length < 2) return;
  const links = items.map((el) => el.querySelector<HTMLElement>('a, button') ?? el);
  const medias = [...panel.children] as HTMLElement[];
  const imgs = medias.map((el) => el.querySelector<HTMLElement>('img') ?? el);

  const count = items.length;
  const steps = count - 1;
  // raw.p: where the scroll puts the wheel, in titles (0 = the first title on
  // the centre line); pos.p: where it is drawn; drive.p: the dragged position
  const raw = { p: 0 };
  const pos = { p: 0 };
  const drive = { p: 0 };
  let active = -1;
  let held = false;
  let canDrag = false;
  let pressing = false;
  let dragged = false;
  let downY = 0;
  let lastY = 0;
  let per = 1;
  let throwTween: gsap.core.Tween | null = null;
  let wheelR = 0;
  let bulge = 0;
  let halfH = 0;
  let turnStep = WHEEL.step;
  let swapSeq = 0;
  let still = false;
  let tl: gsap.core.Timeline | null = null;
  let st: ScrollTrigger | null = null;
  let follow: gsap.QuickToFunc | null = null;
  let goal: number | null = null;
  let resizeTimer = 0;
  let lastW = innerWidth;
  let lastH = 0;

  // the page scroll, through Lenis when it runs, so the two never disagree
  const scrollTo = (y: number, smooth = false) => {
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(y, { immediate: !smooth, force: true });
    else window.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' });
  };

  // the one layout read: the height of the wheel area. The arc meets the
  // margin at the top and bottom of it and bulges towards the picture on the
  // centre line.
  const measure = () => {
    lastH = list.clientHeight;
    halfH = lastH / 2;
    wheelR = WHEEL.radius * lastH;
    bulge = wheelR * (1 - Math.cos(Math.asin(Math.min(1, halfH / wheelR))));
    const span = Math.asin(Math.min(1, (halfH * WHEEL.stillSpan) / wheelR)) / RAD;
    turnStep = still ? Math.min(WHEEL.step, span / ((count - 1) / 2)) : WHEEL.step;
  };

  // d: the title's distance from the centre line, in titles; near: how far
  // it is from being the active one (0 active, 1 not)
  const placeItem = (el: HTMLElement, d: number, near: number) => {
    const a = d * turnStep * RAD;
    const x = bulge - wheelR * (1 - Math.cos(a));
    const y = wheelR * Math.sin(a);
    const e = Math.abs(a) >= Math.PI / 2 ? 1 : Math.min(1, Math.abs(y) / halfH);
    const s = (1 - (1 - WHEEL.dimScale) * near) * (1 - (1 - WHEEL.edgeScale) * e);
    el.style.transform = `translate3d(${x}px,${y}px,0) rotate(${d * turnStep}deg) scale(${s})`;
    el.style.opacity = String((1 - (1 - WHEEL.dim) * near) * (1 - e));
  };

  const render = () => {
    if (!still) setActive(Math.min(steps, Math.max(0, Math.round(pos.p))));
    items.forEach((el, c) => {
      const d = c - pos.p;
      placeItem(el, d, still ? (c === active ? 0 : 1) : Math.min(1, Math.abs(d)));
    });
  };

  const setActive = (idx: number) => {
    if (idx === active) return;
    const prev = active;
    active = idx;
    links.forEach((el, i) => (i === idx ? el.setAttribute('aria-current', 'true') : el.removeAttribute('aria-current')));
    showMedia(idx, prev);
  };

  const hideOthers = (idx: number) => {
    medias.forEach((el, i) => {
      if (i === idx) return;
      gsap.killTweensOf([el, imgs[i]]);
      gsap.set(el, { autoAlpha: 0 });
    });
  };

  // the new picture always fades in on top of the old one; a fast scroll
  // starts several swaps and only the latest tidies the stack
  const showMedia = (idx: number, prev: number) => {
    const layer = medias[idx];
    if (!layer) return;
    const img = imgs[idx];
    const seq = ++swapSeq;
    const settle = () => seq === swapSeq && hideOthers(idx);
    gsap.killTweensOf([layer, img]);
    layer.style.zIndex = String(seq);
    if (prev === -1 || still) {
      gsap.set(layer, { autoAlpha: 1 });
      gsap.set(img, { scale: 1 });
      settle();
      return;
    }
    gsap.fromTo(layer, { autoAlpha: 0 }, { autoAlpha: 1, duration: WHEEL.swap, ease: 'hd.out', onComplete: settle });
    gsap.fromTo(img, { scale: WHEEL.zoom }, { scale: 1, duration: WHEEL.swap, ease: 'hd.out', force3D: true });
  };

  // the wheel heads for the nearest whole title and glides there; while it
  // is held it sticks to the pointer
  const sync = () => {
    const t = held ? raw.p : Math.round(raw.p);
    if (held || !follow) {
      follow?.tween.pause();
      goal = null;
      pos.p = t;
      render();
      return;
    }
    if (t === goal) return;
    goal = t;
    follow(t, pos.p);
  };

  const goTo = (c: number) => {
    if (still || !st) {
      setActive(c);
      render();
      return;
    }
    scrollTo(st.start + ((st.end - st.start) * c) / steps, true);
  };

  // ---- drag: moves the page scroll, so wheel and scrollbar stay one ----
  const dragTo = (p: number) => {
    if (!st) return;
    drive.p = gsap.utils.clamp(0, steps, p);
    scrollTo(st.start + drive.p * per);
  };

  const letGo = () => {
    held = false;
    sync();
  };

  const onPointerDown = (e: PointerEvent) => {
    dragged = false;
    if (!canDrag || !st || e.pointerType === 'touch' || e.button !== 0) return;
    e.preventDefault();
    throwTween?.kill();
    follow?.tween.pause();
    pressing = true;
    held = true;
    downY = lastY = e.clientY;
    per = (st.end - st.start) / steps;
    root.classList.add('is-grabbing');
    dragTo(pos.p);
  };

  // one title of pointer travel is one step of arc on the rim
  const onPointerMove = (e: PointerEvent) => {
    if (!pressing) return;
    if (Math.abs(e.clientY - downY) > DRAG_THRESHOLD) dragged = true;
    dragTo(drive.p - (e.clientY - lastY) / (wheelR * turnStep * RAD));
    lastY = e.clientY;
  };

  // a release throws with inertia and lands on a whole title
  const onPointerUp = () => {
    if (!pressing) return;
    pressing = false;
    root.classList.remove('is-grabbing');
    if (!dragged || !st) {
      letGo();
      return;
    }
    throwTween = gsap.to(drive, {
      inertia: {
        p: { velocity: 'auto', end: (n: number) => gsap.utils.clamp(0, steps, Math.round(n)) },
        resistance: THROW.resistance,
        duration: THROW.duration,
      },
      onUpdate: () => st && scrollTo(st.start + drive.p * per),
      onComplete: letGo,
    });
  };

  const build = () => {
    root.style.setProperty('--sv-steps', String(steps));
    root.style.setProperty('--sv-length', String(WHEEL.length));
    root.classList.add('is-built');
    measure();
    follow = gsap.quickTo(pos, 'p', { duration: WHEEL.smooth, ease: 'hd.out', onUpdate: render });
    // one tween per title: each stretch of the scroll turns the wheel on one
    tl = gsap.timeline({ paused: true, defaults: { ease: 'none', duration: 1, onUpdate: sync } });
    for (let i = 0; i < steps; i++) tl.fromTo(raw, { p: i }, { p: i + 1, immediateRender: false });
    st = ScrollTrigger.create({ trigger: root, start: 'top top', end: 'bottom bottom', scrub: true, animation: tl });
    // start where the page already is (a reload mid-scroll), with no glide
    follow.tween.pause();
    raw.p = st.progress * steps;
    pos.p = goal = Math.round(raw.p);
    render();
    canDrag = true;
    root.classList.add('is-draggable');
    InertiaPlugin.track(drive, 'p');
  };

  const showStill = () => {
    root.classList.add('is-still');
    measure();
    pos.p = (count - 1) / 2;
    setActive(0);
    render();
  };

  const teardown = () => {
    throwTween?.kill();
    if (canDrag) InertiaPlugin.untrack(drive);
    follow?.tween.kill();
    st?.kill();
    tl?.kill();
    throwTween = follow = st = tl = goal = null;
    canDrag = pressing = held = false;
    active = -1;
    root.classList.remove('is-built', 'is-still', 'is-draggable', 'is-grabbing');
  };

  let motion = false;
  const apply = () => {
    teardown();
    still = !motion;
    if (still) showStill();
    else build();
  };

  // a title away from the middle turns the wheel to it; the active one is a
  // normal link; a press that became a drag never clicks
  const indexOf = (node: EventTarget | null) => {
    let el = node as HTMLElement | null;
    while (el && el.parentElement !== list) el = el.parentElement;
    return el ? items.indexOf(el) : -1;
  };

  list.addEventListener('click', (e) => {
    const c = indexOf(e.target);
    if (c === -1) return;
    if (dragged && e.detail) {
      e.preventDefault();
      return;
    }
    if (c === active) return;
    e.preventDefault();
    goTo(c);
  });
  list.addEventListener('focusin', (e) => {
    if (!(e.target as HTMLElement).matches(':focus-visible')) return;
    const c = indexOf(e.target);
    if (c !== -1 && c !== active) goTo(c);
  });
  list.addEventListener('pointerdown', onPointerDown);
  addEventListener('pointermove', onPointerMove);
  addEventListener('pointerup', onPointerUp);
  addEventListener('pointercancel', onPointerUp);

  // the stage is in svh, so a phone's URL bar changes nothing; only a real
  // width or wheel-height change rebuilds
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (innerWidth === lastW && list.clientHeight === lastH) return;
      lastW = innerWidth;
      apply();
    }, 150);
  });

  // the markup shows the first picture before this runs; from here on the
  // script owns which one shows
  medias.forEach((el) => el.classList.remove('is-active'));
  gsap.set(medias, { autoAlpha: 0 });

  gsap.matchMedia().add(
    { motion: '(prefers-reduced-motion: no-preference)', reduce: '(prefers-reduced-motion: reduce)' },
    (ctx) => {
      motion = !!ctx.conditions?.motion;
      apply();
      return () => teardown();
    },
  );
}
