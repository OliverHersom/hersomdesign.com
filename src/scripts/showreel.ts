/**
 * Showreel: small autoplaying player in the hero that scrubs up to the big
 * frame on scroll.
 *
 * The video lives once, in the big frame. Its "small" state is a transform
 * that maps the frame onto the hero's [data-reel-anchor]: a uniform scale
 * (cover-fit to the anchor) plus a clip-path inset on the pane that crops the
 * extra width or height, and a radius divided by the scale so corners read as
 * the anchor's border-radius on screen; scrolling morphs that into the big
 * frame's --reel-radius. Phones (a 3:4 frame): first up to full width as a
 * 16:9 band, then the band opens to 3:4. All geometry comes from offset*
 * values, which ignore transforms, so ScrollTrigger refreshes never measure
 * the animated state.
 *
 * No in-between: once scrolling stops part way, the page glides on to the
 * full player or back to the hero, by the way it was going (SNAP).
 *
 * Glass: the cards' liquid glass (its rim only while hovered). While the
 * player travels it waves like a flag pinned at its left edge (FLAG); it lies
 * flat in the hero and once at full width.
 *
 * Once at full width, a glass play button (the nav's lens) shows; the
 * whole player is the click target. It opens the full video with its sound
 * in a dialog; that video is fetched only then.
 */
import { gsap, ScrollTrigger, getLenis, prefersReducedMotion } from './motion';
import { createGlass } from './glass';
import { NAV_GLASS, supportsNavGlass, glassFilterMarkup, fitGlassFilter } from './nav-glass';

/** the flag wave while the player travels: `amp` of the frame's height at
 *  its peak (half way), crests `length` frame widths apart, `speed` radians
 *  a second as it ripples, plus `travel` radians over the whole way, so it
 *  runs along as you scroll; `shade`: light on its folds */
const FLAG = { amp: 0.05, length: 0.9, speed: 3.2, travel: 7, shade: 1 };

/** while it grows, the top half leads: `warp` is how much wider the top edge
 *  is than the bottom edge at the half-way peak (0.08: 8%) */
const WARP = 0.08;

/** the play button's glass lens (the nav's, see nav-glass.ts): `bevel` px
 *  of rim at a 54px-high pill (scaled with the pill), `depth` how far the rim
 *  pulls in, `dispersion` colour split, `soft` 0 round → 1 even ramp,
 *  `blur` px of frosting. The pill's size, tint and icon are CSS variables
 *  in Showreel.astro. */
const PLAY_LENS = { bevel: 15, depth: 0.85, dispersion: 0.46, soft: 0.46, blur: 3.4 };

/** the play button leans towards the pointer over the player: `pull` of the
 *  pointer's offset from the button's centre, at most `max` px, catching up
 *  over `time` s */
const MAGNET = { pull: 0.06, max: 18, time: 0.7 };

/** gliding on once scrolling stops part way: after `wait` ms still, to the
 *  end it was heading for, unless it had gone less than `hold` of the way
 *  (then back); `time` s for the whole way, at least `min` */
const SNAP = { wait: 220, hold: 0.12, time: 1.3, min: 0.55, margin: 0.004 };

type Geo = {
  phone: boolean;
  /** phones: the 16:9 band's inset, top and bottom, at full width */
  bandY: number;
  dx: number;
  dy: number;
  scale: number;
  insetX: number;
  insetY: number;
  radiusFrom: number;
  radiusTo: number;
  end: number;
};

function docRect(el: HTMLElement) {
  let top = 0;
  let left = 0;
  let node: HTMLElement | null = el;
  while (node) {
    top += node.offsetTop;
    left += node.offsetLeft;
    node = node.offsetParent as HTMLElement | null;
  }
  return { top, left, width: el.offsetWidth, height: el.offsetHeight };
}

export function initShowreel(root: HTMLElement) {
  const frame = root.querySelector<HTMLElement>('[data-reel-frame]');
  const pane = root.querySelector<HTMLElement>('[data-reel-pane]');
  const bleed = root.querySelector<HTMLElement>('[data-reel-bleed]');
  const ui = root.querySelector<HTMLElement>('[data-reel-ui]');
  const video = root.querySelector<HTMLVideoElement>('[data-reel-video]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-reel-toggle]');
  const player = root.querySelector<HTMLDialogElement>('[data-reel-player]');
  const full = root.querySelector<HTMLVideoElement>('[data-reel-full]');
  const close = root.querySelector<HTMLButtonElement>('[data-reel-close]');
  const anchor = document.querySelector<HTMLElement>('[data-reel-anchor]');
  if (!frame || !pane || !bleed || !ui || !video || !toggle || !player || !full || !close) return;

  const reduce = prefersReducedMotion();
  let geo: Geo | null = null;

  /* ---------- scroll: small -> big ---------- */

  function measure(): Geo {
    const f = docRect(frame!);
    const a = docRect(anchor!);
    const scale = Math.max(a.width / f.width, a.height / f.height);
    const radiusTo = parseFloat(getComputedStyle(frame!).getPropertyValue('--reel-radius')) || 50;
    const radiusAnchor = parseFloat(getComputedStyle(anchor!).borderTopLeftRadius) || 32;
    const vh = window.innerHeight;

    const phone = window.matchMedia('(max-width: 860px)').matches;
    return {
      phone,
      bandY: phone ? Math.max(0, (f.height - (f.width * 9) / 16) / 2) : 0,
      dx: a.left + a.width / 2 - (f.left + f.width / 2),
      dy: a.top + a.height / 2 - (f.top + f.height / 2),
      scale,
      insetX: (f.width - a.width / scale) / 2,
      insetY: (f.height - a.height / scale) / 2,
      radiusFrom: radiusAnchor / scale,
      radiusTo,
      // scroll position where the big frame sits centred in the viewport
      end: Math.max(1, f.top - Math.max(0, (vh - f.height) / 2)),
    };
  }

  // The pane's crop, as numbers: the scroll tweens these and writes the
  // clip-path itself. (Tweening the clip-path string garbles: read back, the
  // browser shortens it, and GSAP then pairs up the wrong numbers.)
  const crop = { y: 0, x: 0, r: 0 };
  const writeCrop = () =>
    (pane.style.clipPath = `inset(${crop.y}px ${crop.x}px ${crop.y}px ${crop.x}px round ${crop.r}px)`);

  // how far along (0 → 1): waves the flag, shows the play button
  let progress = reduce || !anchor ? 1 : 0;
  // the share of the way that moves the player (phones: up to the 16:9 band)
  let span = 1;
  const flagState = { amp: 0, length: 1, phase: 0, shade: FLAG.shade, warp: 0 };
  const flag = () => {
    const t = Math.min(1, progress / span);
    const env = Math.sin(Math.PI * t); // 0 in the hero and at full width
    flagState.amp = env > 0.002 ? FLAG.amp * frame.offsetHeight * env : 0;
    flagState.length = FLAG.length * frame.offsetWidth;
    flagState.phase = (performance.now() / 1000) * FLAG.speed + t * FLAG.travel;
    flagState.warp = env > 0.002 ? WARP * env : 0;
    return flagState;
  };

  // the play button shows as the player reaches its full width (set below)
  let UI_AT = 0.9;
  let uiShown = false;
  const syncUi = () => {
    const show = progress >= UI_AT;
    if (show === uiShown) return;
    uiShown = show;
    // fades a CSS variable the glass and icons read, not the layer's opacity:
    // a faded parent would cut the glass off from the video until it ends
    if (show) ui.style.visibility = 'visible';
    gsap.to(ui, show
      ? { '--reel-ui-a': 1, scale: 1, duration: 0.6, ease: 'power2.out', overwrite: true }
      : { '--reel-ui-a': 0, scale: 0.92, duration: 0.3, ease: 'power2.in', overwrite: true,
          onComplete: () => void (ui.style.visibility = 'hidden') });
  };
  gsap.set(ui, { scale: 0.92, '--reel-ui-a': 0 });

  if (anchor && !reduce) {
    ScrollTrigger.addEventListener('refreshInit', () => (geo = measure()));
    geo = measure();
    const coarse = window.matchMedia('(pointer: coarse)').matches;

    const tl = gsap.timeline({
      defaults: { ease: 'none', immediateRender: false },
      scrollTrigger: {
        start: 0,
        end: () => geo!.end,
        // touch: native scrolling runs ahead of the page's script by a frame;
        // a short catch-up keeps the moving player smooth instead of jittery
        scrub: coarse ? 0.35 : true,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          progress = self.progress;
          syncUi();
        },
        onRefresh: (self) => {
          progress = self.progress;
          syncUi();
        },
      },
    });
    const from = {
      x: () => geo!.dx,
      y: () => geo!.dy,
      scale: () => geo!.scale,
      force3D: true,
    };
    // phones: full width as a 16:9 band first (span of the scroll), then open to 3:4
    // (the layout at load decides; the values themselves follow resizes)
    span = geo.phone ? 0.62 : 1;
    UI_AT = geo.phone ? span : 0.9;
    tl.fromTo(frame, from, { x: 0, y: 0, scale: 1, force3D: true, duration: span }, 0)
      .fromTo(
        crop,
        { y: () => geo!.insetY, x: () => geo!.insetX, r: () => geo!.radiusFrom },
        { y: () => geo!.bandY, x: 0, r: () => geo!.radiusTo, duration: span, onUpdate: writeCrop },
        0,
      );
    if (span < 1)
      tl.fromTo(crop, { y: () => geo!.bandY }, { y: 0, duration: 1 - span, onUpdate: writeCrop }, span);
    gsap.set(frame, { x: geo.dx, y: geo.dy, scale: geo.scale });

    // no in-between: glide on (or back) once scrolling stops part way
    const st = tl.scrollTrigger!;
    let idle = 0;
    let gliding = false;
    const snap = (down: boolean) => {
      const p = st.progress;
      if (gliding || p <= SNAP.margin || p >= 1 - SNAP.margin) return;
      const forward = down ? p > SNAP.hold : p > 1 - SNAP.hold;
      const to = forward ? st.end : st.start;
      const dur = Math.max(SNAP.min, SNAP.time * (forward ? 1 - p : p));
      const lenis = getLenis();
      gliding = true;
      window.setTimeout(() => (gliding = false), dur * 1000 + 120);
      if (lenis)
        lenis.scrollTo(to, {
          duration: dur,
          easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
          onComplete: () => (gliding = false),
        });
      else window.scrollTo({ top: to, behavior: 'smooth' });
    };
    ScrollTrigger.create({
      start: 0,
      end: () => geo!.end,
      onUpdate: (self) => {
        const down = self.direction > 0;
        window.clearTimeout(idle);
        idle = window.setTimeout(() => snap(down), SNAP.wait);
      },
    });
    Object.assign(crop, { y: geo.insetY, x: geo.insetX, r: geo.radiusFrom });
    writeCrop();
  } else {
    syncUi();
  }

  /* ---------- liquid glass ---------- */

  // The canvas sits in the bleed box (the frame plus room round it), so the
  // wave can swell the player past its edges. The pane inside it follows the
  // scroll's clip-path inset and radius, and the frame's scale so the rim
  // reads the same size on screen.
  createGlass({
    host: bleed,
    mount: (canvas) => bleed.append(canvas),
    source: () => video,
    box: () => frame,
    observe: frame,
    flag,
    // warm and cool light washing over the folds, like holographic foil
    sheen: true,
    // the rim's refraction only while the player is hovered, as on the cards
    // (the hover only: no smear)
    smear: frame,
    smearTune: { warp: 0, aberration: 0 },
    glassOnHover: true,
    shape: () => {
      const tweened = !!pane.style.clipPath;
      const c = tweened ? [crop.y, crop.x, crop.y, crop.x] : [0, 0, 0, 0];
      const radius = tweened ? crop.r : parseFloat(getComputedStyle(frame).getPropertyValue('--reel-radius')) || 50;
      // the bleed's room round the frame (css px, before the frame's scale)
      const room = [
        -bleed.offsetTop,
        bleed.offsetWidth + bleed.offsetLeft - frame.offsetWidth,
        bleed.offsetHeight + bleed.offsetTop - frame.offsetHeight,
        -bleed.offsetLeft,
      ];
      return {
        inset: [room[0] + c[0], room[1] + c[1], room[2] + c[2], room[3] + c[3]],
        radius,
        scale: Number(gsap.getProperty(frame, 'scale')) || 1,
      };
    },
  });

  /* ---------- play button: the nav's lens ---------- */

  let fitLens = () => {};


  const glass = ui.querySelector<HTMLElement>('[data-reel-glass]');
  if (glass && supportsNavGlass() && !reduce) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    svg.innerHTML = glassFilterMarkup('reel-lens');
    document.body.append(svg);
    const filter = svg.querySelector('filter')!;
    glass.style.setProperty('--reel-lens', 'url(#reel-lens)');
    let w = 0;
    let h = 0;
    fitLens = () => {
      if (w < 2 || h < 2) return;
      // the rim keeps its share of the pill's height
      const bevel = PLAY_LENS.bevel * (h / 54);
      fitGlassFilter(filter, w, h, { ...NAV_GLASS, ...PLAY_LENS, bevel: 1, bevelMin: bevel, bevelMax: bevel });
      glass.classList.add('is-liquid');
    };
    new ResizeObserver(([e]) => {
      const nw = Math.round(e.contentRect.width);
      const nh = Math.round(e.contentRect.height);
      if (nw === w && nh === h) return;
      w = nw;
      h = nh;
      fitLens();
    }).observe(glass);
  }

  // hover over the player lifts the button, and it leans towards the pointer
  const play = ui.querySelector<HTMLElement>('.reel_play');
  if (window.matchMedia('(hover: hover)').matches) {
    const lean = { x: 0, y: 0 };
    const place = () => play && (play.style.translate = `${lean.x.toFixed(2)}px ${lean.y.toFixed(2)}px`);
    const leanTo = (x: number, y: number, time = MAGNET.time) =>
      gsap.to(lean, { x, y, duration: time, ease: 'power3.out', overwrite: true, onUpdate: place });
    toggle.addEventListener('pointerenter', () => frame.classList.add('is-hover'));
    toggle.addEventListener('pointermove', (e) => {
      if (!play || reduce) return;
      const r = play.getBoundingClientRect();
      let x = (e.clientX - (r.left + r.width / 2) - lean.x) * MAGNET.pull;
      let y = (e.clientY - (r.top + r.height / 2) - lean.y) * MAGNET.pull;
      const len = Math.hypot(x, y);
      if (len > MAGNET.max) {
        x *= MAGNET.max / len;
        y *= MAGNET.max / len;
      }
      leanTo(x, y);
    }, { passive: true });
    toggle.addEventListener('pointerleave', () => {
      frame.classList.remove('is-hover');
      leanTo(0, 0, MAGNET.time * 1.4);
    });
  }
  toggle.addEventListener('focus', () => frame.classList.add('is-hover'));
  toggle.addEventListener('blur', () => frame.classList.remove('is-hover'));

  /* ---------- playback ---------- */

  const tryPlay = () => video.play().catch(() => {});

  if (reduce) {
    video.removeAttribute('autoplay');
    video.pause();
  }

  // Only decode while on screen, and not behind the open player.
  let onScreen = false;
  const syncLoop = () => {
    if (onScreen && !player.open) {
      if (!reduce) tryPlay();
    } else {
      video.pause();
    }
  };
  new IntersectionObserver(
    ([entry]) => {
      onScreen = entry.isIntersecting;
      syncLoop();
    },
    { threshold: 0.05 },
  ).observe(frame);

  /* ---------- the player: the full video, with sound ---------- */

  const lockScroll = (on: boolean) => {
    const lenis = getLenis();
    if (lenis) {
      if (on) lenis.stop();
      else lenis.start();
    } else document.documentElement.style.overflow = on ? 'hidden' : '';
  };

  toggle.addEventListener('click', () => {
    if (player.open) return;
    if (!full.getAttribute('src')) full.src = full.dataset.src!;
    player.showModal();
    lockScroll(true);
    syncLoop();
    // within the click, so browsers let it start with its sound
    full.play().catch(() => {});
  });

  close.addEventListener('click', () => player.close());
  // a click beside the video closes it too
  player.addEventListener('click', (e) => e.target === player && player.close());
  // also reached by Escape; the video keeps its place for the next time
  player.addEventListener('close', () => {
    full.pause();
    lockScroll(false);
    syncLoop();
  });
}
