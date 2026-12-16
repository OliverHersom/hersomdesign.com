/**
 * Core Expertise: sector tabs with a match cut (after Annnimate "Image Tabs").
 *
 *  - Change: the open card frame pulls back to 90% on a soft ease-in and the
 *    shot cuts where it moves fastest; the next frame starts at 110% and keeps
 *    shrinking into place, so two frames read as one pull.
 *  - The old copy leaves upward (or downward going back) on a short stagger,
 *    the new copy rises line by line just after the cut.
 *  - Clicking mid-change never waits: the open frame pulls on from wherever it
 *    is, copy that is still leaving finishes before it rises again.
 *  - Arrow keys / Home / End move through the tabs, the card arrows wrap.
 *  - Scroll entrance: frame settles in, heading and copy rise, rows follow.
 *  - Autoplay: once revealed, the next sector opens every `AUTOPLAY` seconds
 *    while the section is on screen. Any choice of the visitor's (a tab, the
 *    card arrows, the arrow keys) stops it for good. Not with reduced motion.
 *    The open row's line fills white from left to right as the time runs
 *    out (eased), then fades as the next row's line starts filling.
 */
import { gsap, ScrollTrigger, SplitText, CustomEase, prefersReducedMotion } from './motion';
import { createGlass } from './glass';

CustomEase.create('ex.cut', 'M0,0 C0.32,0 0.67,0 1,1'); // soft ease-in, fastest at the cut

const DURATION = 0.9;
const STAGGER = 0.06;
const ENTER_EASE = 'hd.out';
const STATE_EASE = 'hd.inOut';
const EXIT_RATIO = 0.45; // exits run in under half the entrance
const EXIT_STAGGER_RATIO = 0.5;
const COPY_DELAY_RATIO = 0.32; // the copy rises on the cut, the frame leads
const OUT_RATIO = 0.32; // share of the change spent pulling back
const PULL_TO = 0.9;
const PULL_FROM = 1.1;
const PULL_MIN = 0.03;
const PULL_FLOOR = 0.35; // a pull that starts part-way is never shorter than this share
const LINE_PARK = 125; // a parked line sits a full mask (line + descender room) below / above its slot
const THUMB_RATIO = 0.7;
const Z_FRONT = 2;
const AUTOPLAY = 4; // seconds per sector
const FILL_EASE = 'sine.inOut'; // the timer line's fill
const FILL_FADE = 0.6; // s: a full line fading once its sector hands over

/** parallax travel per column, of the viewport height, either side of centre */
const PARALLAX = { card: 0.04, head: 0.1, list: 0.18 };
/** scroll entrance: where the card and the rows start from */
const ENTRANCE = { cardY: 60, rowY: 70, rowBlur: 8 };

/**
 * The card's glass: a deep pane, the band reaches far into the card so the
 * render bends well before it meets the edge (defaults in glass.ts GLASS).
 */
const EX_GLASS = { bevel: 0.16, bevelMin: 99, bevelMax: 79, depth: 1.38, dispersion: 0.84, soft: 0.61, specular: 0 };

type Anim = gsap.core.Animation;

// The mp4 fallbacks are rendered onto #0C0C0C (12/255). Keyed out a touch
// above that, so the encoder's ±1-2 levels of noise in the matte go clear too.
const MP4_MATTE: [number, number, number] = [14 / 255, 14 / 255, 14 / 255];

/**
 * Which looping render this browser should play.
 * Every WebKit browser (Safari, and anything on iOS) draws VP9 alpha as black,
 * so it gets the HEVC-alpha file if there is one, else the H.264 mp4 (no
 * alpha: rendered onto #0C0C0C). Everyone else gets the transparent webm, or
 * the mp4 if they can't play VP9.
 */
function videoSource(v: HTMLVideoElement): string | null {
  const ua = navigator.userAgent;
  const webkit = /iPhone|iPad|iPod/.test(ua) || (/AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg\//.test(ua));
  const { webm, hevc, mp4 } = v.dataset;
  const mp4Ok = mp4 && v.canPlayType('video/mp4; codecs="avc1.640028"') ? mp4 : null;
  if (webkit) return hevc && v.canPlayType('video/mp4; codecs="hvc1"') ? hevc : mp4Ok;
  return webm && v.canPlayType('video/webm; codecs="vp09.00.10.08"') ? webm : mp4Ok;
}

export function initExpertise(root: HTMLElement) {
  const tablist = root.querySelector<HTMLElement>('[data-ex-tabs]');
  const tabs = [...root.querySelectorAll<HTMLElement>('[data-ex-tab]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[data-ex-panel]')];
  const slides = [...root.querySelectorAll<HTMLElement>('[data-ex-slide]')];
  const prev = root.querySelector<HTMLElement>('[data-ex-prev]');
  const next = root.querySelector<HTMLElement>('[data-ex-next]');
  const n = Math.min(tabs.length, panels.length, slides.length);
  if (!tablist || n < 2) return;

  const reduce = prefersReducedMotion();
  let active = Math.max(0, tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'));
  let front = active;
  let swapId = 0;
  let revealed = reduce;
  const motion = new Set<Anim>();
  const copy = panels.map(() => ({ enter: null as Anim | null, exit: null as Anim | null }));
  const thumbs = tabs.map(() => ({ on: null as Anim | null, target: 0, hover: null as Anim | null }));

  const track = <T extends Anim>(a: T) => (motion.add(a), a);
  const stopMotion = () => {
    motion.forEach((a) => a.kill());
    motion.clear();
  };
  const linesOf = (k: number) => [...panels[k].querySelectorAll<HTMLElement>('.ex_line')];
  const setPanel = (k: number, on: boolean) => gsap.set(panels[k], { visibility: on ? 'visible' : 'hidden' });
  const timing = () => (reduce ? { d: 0, s: 0 } : { d: DURATION, s: STAGGER });

  // ---- copy lines (re-split on reflow, kept in step with the current state) ----
  panels.forEach((panel, k) => {
    panel.querySelectorAll<HTMLElement>('[data-ex-split]').forEach((el) =>
      SplitText.create(el, {
        type: 'lines',
        mask: 'lines',
        linesClass: 'ex_line',
        autoSplit: true,
        onSplit: (self) => {
          gsap.set(self.lines, { yPercent: k === active && revealed ? 0 : LINE_PARK });
        },
      }),
    );
  });

  function syncTabs(j: number) {
    tabs.forEach((t, k) => {
      t.setAttribute('aria-selected', k === j ? 'true' : 'false');
      t.setAttribute('tabindex', k === j ? '0' : '-1');
    });
  }

  // ---- looping renders: only the open frame's loop plays, only on screen ----
  const videos = reduce ? [] : slides.map((s) => s.querySelector<HTMLVideoElement>('[data-ex-video]'));
  let onScreen = false;

  function syncVideos() {
    videos.forEach((v, i) => {
      if (!v) return;
      if (i !== front || !onScreen) {
        if (!v.paused) v.pause();
        return;
      }
      if (!v.dataset.loaded) {
        const src = videoSource(v);
        v.dataset.loaded = src ? '1' : '0';
        if (!src) return;
        v.addEventListener('playing', () => slides[i].classList.add('is-playing'), { once: true });
        v.src = src;
      }
      if (v.dataset.loaded === '1') v.play().catch(() => {});
    });
  }

  if (videos.some(Boolean)) {
    new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting;
        syncVideos();
      },
      { rootMargin: '150px 0px' },
    ).observe(root);
  }

  // ---- liquid glass over each frame: the render (still, then its loop) is
  // drawn through a bevelled pane; transparent around it, so the card shows ----
  slides.forEach((slide, i) => {
    const img = slide.querySelector<HTMLImageElement>('img');
    if (!img) return;
    createGlass({
      host: slide,
      mount: (canvas) => slide.append(canvas),
      source: () => (videos[i] && slide.classList.contains('is-playing') ? videos[i] : img),
      transparent: true,
      // the mp4 fallback has the render flattened onto #0C0C0C: key it out
      matte: () => {
        const v = videos[i];
        return v && slide.classList.contains('is-playing') && v.dataset.mp4 && v.currentSrc.endsWith(v.dataset.mp4)
          ? MP4_MATTE
          : null;
      },
      active: () => slide.style.visibility !== 'hidden',
      observe: root,
      // a deep pane: the band reaches far into the card, so the render bends
      // well before it meets the edge
      tune: EX_GLASS,
    });
  });

  // only the open frame shows; the cut swaps which one that is
  function restackTo(k: number) {
    front = k;
    slides.forEach((el, i) =>
      gsap.set(el, i === k ? { zIndex: Z_FRONT, autoAlpha: 1 } : { zIndex: 0, autoAlpha: 0, scale: 1 }),
    );
    syncVideos();
  }

  function matchCut(tl: gsap.core.Timeline, j: number, d: number) {
    const k = front;
    if (j === k) {
      restackTo(k);
      tl.add(track(gsap.to(slides[k], { scale: 1, duration: d, ease: ENTER_EASE })), 0);
      return;
    }
    const s0 = Number(gsap.getProperty(slides[k], 'scale'));
    const to = Math.min(PULL_TO, s0 - PULL_MIN);
    const out = d * OUT_RATIO * Math.min(1, Math.max(PULL_FLOOR, (s0 - to) / (1 - PULL_TO)));
    tl.add(track(gsap.fromTo(slides[k], { scale: s0 }, { scale: to, duration: out, ease: 'ex.cut' })), 0);
    tl.add(track(gsap.timeline().call(() => restackTo(j), undefined, out)), 0);
    tl.add(
      track(gsap.fromTo(slides[j], { scale: PULL_FROM }, { scale: 1, duration: d, ease: ENTER_EASE, immediateRender: false })),
      out,
    );
  }

  // an exit already running finishes on its own; lines still parked stay parked
  function copyOut(tl: gsap.core.Timeline, i: number, dir: number, d: number, s: number) {
    const c = copy[i];
    c.enter?.kill();
    c.enter = null;
    if (c.exit?.isActive()) return;
    const shown = linesOf(i).filter((l) => Math.abs(Number(gsap.getProperty(l, 'yPercent'))) < 100);
    if (!shown.length) {
      setPanel(i, false);
      return;
    }
    c.exit = gsap.to(shown, {
      yPercent: -LINE_PARK * dir,
      duration: d * EXIT_RATIO,
      stagger: s * EXIT_STAGGER_RATIO,
      ease: ENTER_EASE,
      overwrite: 'auto',
      onComplete: () => {
        if (active !== i) setPanel(i, false);
      },
    });
    tl.add(c.exit, 0);
  }

  // a panel that is still leaving rises again only once its exit has landed
  function copyIn(tl: gsap.core.Timeline, j: number, dir: number, d: number, s: number) {
    const c = copy[j];
    const wait = c.exit?.isActive() ? c.exit.totalDuration() - c.exit.totalTime() : 0;
    setPanel(j, true);
    c.enter = gsap.fromTo(
      linesOf(j),
      { yPercent: LINE_PARK * dir },
      { yPercent: 0, duration: d, stagger: s, ease: ENTER_EASE, immediateRender: false },
    );
    tl.add(c.enter, Math.max(wait, d * COPY_DELAY_RATIO));
  }

  function thumbsTo(tl: gsap.core.Timeline, j: number, d: number) {
    thumbs.forEach((th, k) => {
      const target = k === j ? 1 : 0;
      if (th.target === target) return;
      th.on?.kill();
      th.target = target;
      th.on = gsap.to(tabs[k], {
        '--ex-on': target,
        duration: d * THUMB_RATIO * (target ? 1 : EXIT_RATIO * 2),
        ease: STATE_EASE,
      });
      tl.add(th.on, 0);
    });
  }

  function hoverTo(k: number, value: number) {
    const th = thumbs[k];
    th.hover?.kill();
    th.hover = gsap.to(tabs[k], { '--ex-h': value, duration: value ? 0.4 : 0.24, ease: STATE_EASE });
  }

  // only the latest change normalises the stack
  function settle(id: number) {
    if (id !== swapId) return;
    stopMotion();
    restackTo(active);
    gsap.set(slides[active], { scale: 1 });
    copy.forEach((c, k) => {
      if (k === active || c.exit?.isActive()) return;
      setPanel(k, false);
      gsap.set(linesOf(k), { yPercent: LINE_PARK });
    });
  }

  function select(j: number, dir = j > active ? 1 : -1) {
    if (j === active || j < 0 || j >= n) return;
    const was = active;
    const { d, s } = timing();
    const id = ++swapId;
    stopMotion();
    active = j;
    syncTabs(j);
    const tl = gsap.timeline({ onComplete: () => settle(id) });
    matchCut(tl, j, d);
    copyOut(tl, was, dir, d, s);
    copyIn(tl, j, dir, d, s);
    thumbsTo(tl, j, d);
  }

  // ---- autoplay (started by the scroll entrance below) ----
  // The timer is the open row's line filling (--ex-fill 0 → 1, see the CSS).
  let auto: gsap.core.Tween | null = null;
  let autoOn = false; // until the visitor chooses
  let inView = false;
  /** a row's full line fades out, then sits empty again */
  const fadeFill = (k: number) =>
    gsap.to(tabs[k], {
      '--ex-fill-a': 0,
      duration: FILL_FADE,
      ease: 'power2.out',
      overwrite: true,
      onComplete: () => gsap.set(tabs[k], { '--ex-fill': 0, '--ex-fill-a': 1 }),
    });
  const autoStart = () => {
    const tab = tabs[active];
    gsap.killTweensOf(tab, '--ex-fill,--ex-fill-a');
    gsap.set(tab, { '--ex-fill': 0, '--ex-fill-a': 1 });
    auto = gsap.to(tab, { '--ex-fill': 1, duration: AUTOPLAY, ease: FILL_EASE, onComplete: autoNext });
  };
  const autoNext = () => {
    auto = null;
    if (!autoOn) return;
    // a hidden browser tab skips the change and counts again
    if (inView && !document.hidden) {
      fadeFill(active);
      select((active + 1) % n, 1);
    }
    autoStart();
  };
  const autoRun = () => {
    if (!autoOn) return;
    if (auto) auto.resume();
    else autoStart();
  };
  const autoStop = () => {
    if (!autoOn) return;
    autoOn = false;
    auto?.kill();
    auto = null;
    fadeFill(active);
  };
  /** a change the visitor asked for: stops the autoplay first */
  const choose = (j: number, dir?: number) => {
    autoStop();
    select(j, dir);
  };

  // ---- events ----
  tabs.forEach((t, k) => {
    t.addEventListener('click', () => choose(k));
    t.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && hoverTo(k, 1));
    t.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hoverTo(k, 0));
  });

  tablist.addEventListener('keydown', (e) => {
    const k = tabs.indexOf(e.target as HTMLElement);
    if (k < 0) return;
    let j: number | null = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') j = (k + 1) % n;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') j = (k - 1 + n) % n;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = n - 1;
    if (j === null) return;
    e.preventDefault();
    tabs[j].focus();
    choose(j);
  });

  prev?.addEventListener('click', () => choose((active - 1 + n) % n, -1));
  next?.addEventListener('click', () => choose((active + 1) % n, 1));

  // ---- initial state ----
  syncTabs(active);
  gsap.set(slides, { transformOrigin: '50% 50%' });
  restackTo(active);
  panels.forEach((_, k) => setPanel(k, k === active));
  tabs.forEach((t, k) => {
    thumbs[k].target = k === active ? 1 : 0;
    gsap.set(t, { '--ex-on': thumbs[k].target, '--ex-h': 0 });
  });

  if (reduce) return;

  // ---- parallax: the three columns travel at their own speeds ----
  // Side by side only (stacked, they would run into each other). Each one is
  // at its laid-out spot when the section is centred in the viewport: the
  // card lags a little, the heading a bit more, the list the most, so it
  // overtakes them on the way up. Speeds are px per viewport height scrolled.
  const cardwrap = root.querySelector<HTMLElement>('.ex_cardwrap');
  const head = root.querySelector<HTMLElement>('.ex_head');
  gsap.matchMedia().add('(min-width: 961px)', () => {
    const layers: [HTMLElement | null, number][] = [
      [cardwrap, PARALLAX.card],
      [head, PARALLAX.head],
      [tablist, PARALLAX.list],
    ];
    layers.forEach(([el, speed]) => {
      if (!el) return;
      gsap.fromTo(
        el,
        { y: () => speed * innerHeight },
        {
          y: () => -speed * innerHeight,
          ease: 'none',
          scrollTrigger: { trigger: root, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
        },
      );
    });
  });

  // ---- scroll entrance ----
  // In the order of depth: the card settles first, the heading rises line by
  // line, the rows come up last from further down (they lag furthest in the
  // parallax too) and sharpen as they land.
  const headSplits = [...root.querySelectorAll<HTMLElement>('[data-ex-heading]')].map((el) =>
    SplitText.create(el, {
      type: 'lines',
      mask: 'lines',
      linesClass: 'ex_hline',
      autoSplit: true,
      onSplit: (self) => {
        gsap.set(self.lines, { yPercent: revealed ? 0 : LINE_PARK });
      },
    }),
  );
  const arrows = root.querySelector<HTMLElement>('.ex_arrows');
  const enter = ENTRANCE;
  gsap.set(slides[active], { autoAlpha: 0, scale: PULL_FROM, y: enter.cardY });
  gsap.set(tabs, { autoAlpha: 0, y: enter.rowY, filter: `blur(${enter.rowBlur}px)` });
  if (arrows) gsap.set(arrows, { autoAlpha: 0, y: -8 });

  ScrollTrigger.create({
    trigger: root,
    start: 'top 70%',
    once: true,
    onEnter: () => {
      revealed = true;
      const tl = gsap.timeline({ defaults: { ease: ENTER_EASE } });
      tl.to(slides[front], { autoAlpha: 1, duration: 0.7, ease: 'power1.out' }, 0)
        .to(slides[front], { scale: 1, y: 0, duration: 1.8 }, 0)
        .to(headSplits.flatMap((s) => s.lines), { yPercent: 0, duration: 1.2, stagger: 0.09 }, 0.2)
        .to(linesOf(active), { yPercent: 0, duration: 1.1, stagger: STAGGER }, 0.6)
        .to(
          tabs,
          { autoAlpha: 1, y: 0, filter: 'blur(0px)', duration: 1.3, stagger: 0.12, clearProps: 'filter' },
          0.45,
        );
      if (arrows) tl.to(arrows, { autoAlpha: 1, y: 0, duration: 0.8 }, 0.9);
      autoOn = true;
      autoRun(); // the first change 4s after the section arrives
    },
  });

  // the autoplay only counts while the section is on screen (off screen it
  // waits, and carries on where it was when it comes back)
  ScrollTrigger.create({
    trigger: root,
    start: 'top bottom',
    end: 'bottom top',
    onToggle: (self) => {
      inView = self.isActive;
      if (!autoOn) return;
      if (inView) autoRun();
      else auto?.pause();
    },
  });
}
