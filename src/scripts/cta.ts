/**
 * CTA (components/Cta.astro): the card burst behind the call to action.
 *
 * three.js and the scene load only once the section is within a screen of
 * the viewport (a separate chunk, so the rest of the page never waits on it),
 * and the scene only animates while the section is on screen. The heading
 * and buttons rise in as the section arrives.
 */
import { gsap, prefersReducedMotion } from './motion';

type Burst = { play(): void; pause(): void; destroy(): void };

/** The scene has no background of its own: the page (and the fixed scene
 *  behind it) shows through. Figma's 40% black shade is applied to the cards
 *  only (dim), and its fade from the top is a mask on the scene (Cta.astro). */
const SCENE = { transparent: true, dim: 0.6, background: '#070707' };

/** Which scene runs: 'spiral' (cards recede down a turning tunnel,
 *  spiral.js) or 'burst' (cards fly out of a ring, burst.js).
 *  `?cta=burst` / `?cta=spiral` in the URL overrides it, for comparing. */
const VARIANT: 'spiral' | 'burst' = 'spiral';

const variant = () => {
  const q = new URLSearchParams(location.search).get('cta');
  return q === 'burst' || q === 'spiral' ? q : VARIANT;
};

export function initCta(root: HTMLElement) {
  const host = root.querySelector<HTMLElement>('[data-cta-scene]');
  const shots: string[] = JSON.parse(root.dataset.ctaShots || '[]');
  initReveal(root);
  if (!host || !shots.length) return;

  let burst: Burst | null = null;
  let loading = false;
  let onScreen = false;

  const start = async () => {
    if (burst || loading) return;
    loading = true;
    try {
      if (variant() === 'spiral') {
        const { createSpiral, SPIRAL_DEFAULTS } = await import('./spiral.js');
        // slider panel: dev server, or ?tune on the live site (spiral-tuner.ts)
        const tuner = await import('./spiral-tuner');
        const tune = tuner.tunerEnabled();
        // the spiral keeps its own tuned brightness (SPIRAL_DEFAULTS.dim)
        const scene = { transparent: SCENE.transparent, background: SCENE.background };
        const spiral = createSpiral(host, { images: shots, ...scene, ...(tune ? tuner.savedTuning() : {}) });
        burst = spiral as Burst;
        if (tune) tuner.mountTuner(spiral, { ...SPIRAL_DEFAULTS, ...scene } as Record<string, number>);
      } else {
        const { createBurst } = await import('./burst.js');
        burst = createBurst(host, { images: shots, ...SCENE }) as Burst;
      }
      host.dataset.variant = variant();
      if (!onScreen) burst.pause();
      requestAnimationFrame(() => host.classList.add('is-live'));
    } catch {
      // no WebGL: the poster stays
    }
  };

  // load a screen ahead, so it is running by the time it is seen
  new IntersectionObserver(
    ([e]) => {
      if (e.isIntersecting) start();
    },
    { rootMargin: '100% 0px' },
  ).observe(root);

  // animate only while visible
  new IntersectionObserver(([e]) => {
    onScreen = e.isIntersecting;
    if (!burst) return;
    if (onScreen) burst.play();
    else burst.pause();
  }).observe(root);
}

function initReveal(root: HTMLElement) {
  if (prefersReducedMotion()) return;
  const items = root.querySelectorAll('[data-cta-reveal]');
  gsap.from(items, {
    y: 36,
    opacity: 0,
    duration: 1.2,
    ease: 'hd.out',
    stagger: 0.12,
    scrollTrigger: { trigger: root, start: 'top 60%', once: true },
  });
}
