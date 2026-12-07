/**
 * Floating navbar.
 *
 * Wide open over the hero; once the page scrolls past the threshold the
 * background's two sides close in from the screen edges into a pill and the
 * logo / right group ride those edges inward. Scrolling back opens it again.
 *
 * Adapted from the Annnimate floating-navbar pattern:
 *  - the way back uses easeReverse so it reacts with the same fast-start curve
 *  - geometry is measured from a docked layout applied for one synchronous
 *    read (never painted), so nothing is typed in px
 *  - optional: past [data-nav-hide-start] the bar hides on scroll down
 */
import { gsap, ScrollTrigger } from './motion';
import { placeNavGlass, supportsNavGlass } from './nav-glass';

type Geo = {
  pillW: number;
  pillH: number;
  dx: number[];
  dy: number;
  clipX: number;
  clipTop: number;
  clipBottom: number;
  restBottom: number;
  radius: number;
};

const HYSTERESIS = 24;
const CONTENT_LAG = 0.04;
const LIFT_SCALE = 0.82;
const PILL_PAD_X = 32;
const PILL_PAD_Y = 22;
const RM_FADE = 0.2;
const RESIZE_DEBOUNCE = 150;

export function initFloatingNavbar(header: HTMLElement) {
  const bg = header.querySelector<HTMLElement>('[data-nav-bg]');
  const nav = header.querySelector<HTMLElement>('[data-nav-row]');
  const logo = header.querySelector<HTMLElement>('[data-nav-logo]');
  const end = header.querySelector<HTMLElement>('[data-nav-end]');
  const links = Array.from(header.querySelectorAll<HTMLElement>('[data-nav-link]'));
  const hideStart = document.querySelector<HTMLElement>('[data-nav-hide-start]');
  const lens = header.querySelector<HTMLElement>('[data-nav-glass]');
  const lensFilter = header.querySelector<SVGFilterElement>('[data-nav-glass-filter]');
  if (!bg || !nav || !logo || !end) return null;
  const liquidOk = !!lens && !!lensFilter && supportsNavGlass();

  const items = [logo, ...links, end];

  const threshold = parseFloat(header.dataset.dockThreshold ?? '80');
  const duration = parseFloat(header.dataset.dockDuration ?? '0.5');
  const offset = parseFloat(header.dataset.dockOffset ?? '14');
  const ease = header.dataset.dockEase ?? 'hd.out';
  const releaseAt = Math.max(1, threshold - HYSTERESIS);

  let geo: Geo;
  let tl: gsap.core.Timeline | null = null;
  let rmFade: gsap.core.Tween | null = null;
  let trigger: ScrollTrigger | null = null;
  let isDocked = false;
  let reducedMotion = false;
  let ready = false;
  let lastWidth = 0;
  let resizeTimer: number | undefined;

  const isShown = (el: Element) => el.getClientRects().length > 0;

  function measure(): Geo {
    gsap.set([...items, nav], { x: 0, y: 0 });
    const width = header.getBoundingClientRect().width;
    const barH = header.offsetHeight;
    const bgH = bg!.offsetHeight;
    const rest = items.map((el) => el.getBoundingClientRect().left);

    header.classList.add('is-measuring');
    const docked = items.map((el) => el.getBoundingClientRect());
    const rowH = Math.max(...docked.map((r) => r.height));
    header.classList.remove('is-measuring');

    const rowLeft = docked[0].left;
    const rowRight = docked[docked.length - 1].right;
    const pillW = rowRight - rowLeft + PILL_PAD_X * 2;
    const pillH = rowH + PILL_PAD_Y * 2;
    const pillX = (width - pillW) / 2;
    const shift = pillX + PILL_PAD_X - rowLeft;

    return {
      pillW,
      pillH,
      dx: items.map((el, i) => (isShown(el) ? docked[i].left + shift - rest[i] : 0)),
      dy: offset + pillH / 2 - barH / 2,
      clipX: pillX,
      clipTop: offset,
      clipBottom: Math.max(0, bgH - offset - pillH),
      restBottom: Math.max(0, bgH - barH),
      radius: pillH / 2,
    };
  }

  const glass = (p: number) => ({
    '--nav-fill': p,
    '--nav-blur': `${16 * p}px`,
  });

  function build() {
    const liquid = liquidOk && !reducedMotion;
    header.classList.toggle('has-liquid', liquid);
    if (liquid) placeNavGlass(lens!, lensFilter!, geo.clipX, geo.clipTop, geo.pillW, geo.pillH);

    tl = gsap.timeline({ paused: true, defaults: { ease, force3D: true, immediateRender: false, easeReverse: true } as gsap.TweenVars });
    tl.fromTo(
      bg,
      { '--nav-ct': '0px', '--nav-cx': '0px', '--nav-cb': `${geo.restBottom}px`, '--nav-cr': '0px' },
      { '--nav-ct': `${geo.clipTop}px`, '--nav-cx': `${geo.clipX}px`, '--nav-cb': `${geo.clipBottom}px`, '--nav-cr': `${geo.radius}px`, duration },
      0,
    );
    if (liquid) {
      // the frosted bar closes in, then hands over to the lens once it is a pill
      tl.fromTo(bg, glass(0), { ...glass(1), duration: duration * 0.5 }, 0)
        .to(bg, { ...glass(0), duration: duration * 0.5 }, duration * 0.55)
        .fromTo(lens!, { opacity: 0 }, { opacity: 1, duration: duration * 0.6 }, duration * 0.4);
    } else {
      tl.fromTo(bg, glass(0), { ...glass(1), duration }, 0);
    }
    tl.fromTo(logo, { x: 0 }, { x: geo.dx[0], duration }, CONTENT_LAG);
    if (links.length) {
      tl.fromTo(links, { x: 0 }, { x: (i: number) => geo.dx[1 + i], duration }, CONTENT_LAG);
    }
    tl.fromTo(end, { x: 0 }, { x: geo.dx[items.length - 1], duration }, CONTENT_LAG).fromTo(
      nav,
      { y: 0 },
      { y: geo.dy, duration: duration * LIFT_SCALE },
      CONTENT_LAG,
    );
  }

  function swapReduced(p: number) {
    tl!.pause().progress(p);
    rmFade?.kill();
    rmFade = gsap.fromTo(bg, glass(1 - p), { ...glass(p), duration: RM_FADE, ease: 'power1.out' });
  }

  function dock() {
    if (isDocked) return;
    isDocked = true;
    header.classList.add('is-docked');
    reducedMotion ? swapReduced(1) : tl!.play();
  }

  function undock() {
    if (!isDocked) return;
    isDocked = false;
    header.classList.remove('is-docked');
    reducedMotion ? swapReduced(0) : tl!.reverse();
  }

  function setup() {
    trigger?.kill();
    tl?.kill();
    rmFade?.kill();

    geo = measure();
    build();
    lastWidth = header.getBoundingClientRect().width;

    const y = window.scrollY;
    isDocked = isDocked ? y >= releaseAt : y >= threshold;
    tl!.progress(1, true);
    if (!isDocked) tl!.progress(0, true);
    header.classList.toggle('is-docked', isDocked);

    trigger = ScrollTrigger.create({
      start: 0,
      end: 'max',
      onUpdate(self) {
        const s = self.scroll();
        if (!isDocked && s >= threshold) dock();
        else if (isDocked && s < releaseAt) undock();
      },
    });
  }

  const hideTrigger = hideStart
    ? ScrollTrigger.create({
        trigger: hideStart,
        start: 'top top',
        end: 'max',
        onUpdate: (self) => header.classList.toggle('is-hidden', self.direction === 1),
        onLeaveBack: () => header.classList.remove('is-hidden'),
      })
    : null;

  function onResize() {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      // height-only resizes (mobile URL bar) keep the geometry
      if (header.getBoundingClientRect().width !== lastWidth) setup();
    }, RESIZE_DEBOUNCE);
  }
  window.addEventListener('resize', onResize);

  if (document.readyState !== 'complete') {
    window.addEventListener('load', () => ready && setup(), { once: true });
  }

  const mm = gsap.matchMedia();
  mm.add({ reduce: '(prefers-reduced-motion: reduce)' }, (ctx) => {
    reducedMotion = !!ctx.conditions?.reduce;
    if (ready) requestAnimationFrame(setup);
  });

  setup();
  ready = true;
  document.fonts?.ready.then(setup);

  return {
    dock,
    undock,
    refresh: setup,
    kill() {
      window.removeEventListener('resize', onResize);
      clearTimeout(resizeTimer);
      mm.revert();
      trigger?.kill();
      hideTrigger?.kill();
      tl?.kill();
      rmFade?.kill();
      gsap.set([bg, nav, ...items, ...(lens ? [lens] : [])], { clearProps: 'all' });
      header.classList.remove('is-docked', 'is-hidden', 'has-liquid');
    },
  };
}
