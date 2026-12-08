/**
 * Showreel: small autoplaying player in the hero that scrubs up to the big
 * frame on scroll.
 *
 * The video lives once, in the big frame. Its "small" state is a transform
 * that maps the frame onto the hero's [data-reel-anchor]: a uniform scale
 * (cover-fit to the anchor) plus a clip-path inset that crops the extra width
 * or height, and a radius divided by the scale so corners read as the
 * anchor's border-radius on screen; scrolling morphs that into the big
 * frame's --reel-radius. All geometry comes from offset* values, which ignore transforms,
 * so ScrollTrigger refreshes never measure the animated state.
 */
import { gsap, ScrollTrigger, getLenis, prefersReducedMotion } from './motion';
import { createGlass } from './glass';

type Geo = {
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
  const video = root.querySelector<HTMLVideoElement>('[data-reel-video]');
  const toggle = root.querySelector<HTMLButtonElement>('[data-reel-toggle]');
  const anchor = document.querySelector<HTMLElement>('[data-reel-anchor]');
  if (!frame || !video || !toggle) return;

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

    return {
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

  const clip = (iy: number, ix: number, r: number) => `inset(${iy}px ${ix}px ${iy}px ${ix}px round ${r}px)`;

  if (anchor && !reduce) {
    ScrollTrigger.addEventListener('refreshInit', () => (geo = measure()));
    geo = measure();

    gsap.fromTo(
      frame,
      {
        x: () => geo!.dx,
        y: () => geo!.dy,
        scale: () => geo!.scale,
        clipPath: () => clip(geo!.insetY, geo!.insetX, geo!.radiusFrom),
      },
      {
        x: 0,
        y: 0,
        scale: 1,
        clipPath: () => clip(0, 0, geo!.radiusTo),
        ease: 'none',
        scrollTrigger: {
          start: 0,
          end: () => geo!.end,
          scrub: true,
          invalidateOnRefresh: true,
        },
      },
    );
  }

  /* ---------- liquid glass ---------- */

  // The rim follows the visible pane: the scroll tween's clip-path inset and
  // radius, and the frame's scale so the band reads the same size on screen.
  const media = video.parentElement as HTMLElement;
  createGlass({
    host: media,
    mount: (canvas) => video.after(canvas),
    source: () => video,
    observe: frame,
    shape: () => {
      const m = frame.style.clipPath.match(/inset\(([^)]*)\)/);
      const nums = m ? (m[1].match(/-?[\d.]+/g) ?? []).map(Number) : [];
      const radius = nums.length >= 5 ? nums[4] : geo?.radiusTo ?? (parseFloat(getComputedStyle(frame).getPropertyValue('--reel-radius')) || 50);
      return {
        inset: nums.length >= 4 ? [nums[0], nums[1], nums[2], nums[3]] : [0, 0, 0, 0],
        radius,
        scale: Number(gsap.getProperty(frame, 'scale')) || 1,
      };
    },
  });

  /* ---------- playback ---------- */

  const tryPlay = () => video.play().catch(() => {});

  if (reduce) {
    video.removeAttribute('autoplay');
    video.pause();
  }

  // Only decode while on screen.
  new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) {
        if (!reduce || !video.muted) tryPlay();
      } else {
        video.pause();
      }
    },
    { threshold: 0.05 },
  ).observe(frame);

  function setSound(on: boolean) {
    video!.muted = !on;
    frame!.classList.toggle('is-active', on);
    toggle!.setAttribute('aria-pressed', String(on));
    frame!.dispatchEvent(new CustomEvent('cursor:update', { bubbles: true }));
  }

  toggle.addEventListener('click', () => {
    if (video.muted) {
      setSound(true);
      video.currentTime = 0;
      tryPlay();
      // From the small player, bring the big frame into view first.
      if (geo && window.scrollY < geo.end - 4) {
        const lenis = getLenis();
        if (lenis) lenis.scrollTo(geo.end, { duration: 1.4 });
        else window.scrollTo({ top: geo.end, behavior: reduce ? 'auto' : 'smooth' });
      }
    } else {
      setSound(false);
    }
  });
}
