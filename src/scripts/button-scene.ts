/**
 * Primary buttons: a Unicorn Studio scene animates inside each one
 * (project 1NoOBFdsiTDncLSkGI0P), and runs faster on hover.
 *
 * - Scenes are added with addScene once the runtime is on the page and the
 *   button nears the viewport, so they never compete with first paint. They
 *   can start before the backdrop, so scene-backdrop.ts finds its scene by
 *   element, not by its place in UnicornStudio.scenes.
 * - Hover tweens a multiplier on every animating layer's speed; the runtime
 *   reads `speed` each frame, so the change is smooth.
 * - Reduced motion: the scene loads but holds still. Save-Data: no scene,
 *   the button keeps only its glass, glow and border.
 */
import { gsap, prefersReducedMotion } from './motion';
import { lensOverScene } from './button-lens';
import { url } from '@/lib/url';

const PROJECT_ID = '1NoOBFdsiTDncLSkGI0P';
const RUNTIME = url('/vendor/unicornStudio-2.6.1.umd.js');

/** the scene's motion (tuned with a slider panel, 10 Dec 2026) */
const BUTTON_SCENE = {
  speed: 0.8, // x the scene's own animation speed, at rest
  hover: 3, // x that, while hovered
  ramp: 0.75, // s to speed up / slow down
};

type Layer = { speed: number; animating?: boolean };
type Scene = {
  layers: Layer[];
  destroy?: () => void;
  renderFrame?: (...args: unknown[]) => unknown;
  rendering?: boolean;
};
type Runtime = {
  addScene: (opts: Record<string, unknown>) => Promise<Scene>;
};

let booted = false;
let uid = 0;

function runtime(): Promise<Runtime> {
  const ready = () => (window as unknown as { UnicornStudio?: Runtime }).UnicornStudio;
  const now = ready();
  if (now) return Promise.resolve(now);

  return new Promise((resolve, reject) => {
    // the backdrop's loader may already be fetching it
    let tag = document.querySelector<HTMLScriptElement>(`script[src="${RUNTIME}"]`);
    if (!tag) {
      tag = document.createElement('script');
      tag.src = RUNTIME;
      tag.async = true;
      document.head.appendChild(tag);
    }
    tag.addEventListener('load', () => resolve(ready()!), { once: true });
    tag.addEventListener('error', reject, { once: true });
  });
}

function speedControl(btn: HTMLElement, scene: Scene) {
  const layers = scene.layers.filter((l) => l.animating);
  const base = layers.map((l) => l.speed);
  const state = { m: 1 };
  const apply = () => layers.forEach((l, i) => (l.speed = base[i] * BUTTON_SCENE.speed * state.m));
  const to = (m: number) =>
    gsap.to(state, { m, duration: BUTTON_SCENE.ramp, ease: 'power2.out', overwrite: true, onUpdate: apply });
  const on = () => to(BUTTON_SCENE.hover);
  const off = () => to(1);

  btn.addEventListener('pointerenter', on);
  btn.addEventListener('pointerleave', off);
  btn.addEventListener('focus', on);
  btn.addEventListener('blur', off);
  apply();
}

async function mount(btn: HTMLElement) {
  const host = btn.querySelector<HTMLElement>('[data-btn-scene-mount]');
  if (!host) return;
  host.id ||= `btn-scene-${++uid}`;

  try {
    const us = await runtime();
    const scene = await us.addScene({
      elementId: host.id,
      projectId: PROJECT_ID,
      production: true,
      // fixed, not the screen's (tuned, 14 Dec 2026): the scene's effects are sized in
      // canvas pixels, so following devicePixelRatio drew a different picture on phones
      dpi: 1.5,
      // always the Desktop breakpoint: the scene's Tablet and Mobile values
      // (picked by the window's CSS width, so also by browser zoom) turn the
      // button pink. The button is the same pill at every width.
      breakpointWidth: 1440,
      scale: 1,
      fps: 60,
      lazyLoad: false,
    });
    lensOverScene(btn, host, scene);
    host.classList.add('is-ready');
    speedControl(btn, scene);
  } catch (err) {
    console.warn('[button] scene failed to load', err);
  }
}

export function initButtonScenes() {
  if (booted) return;
  booted = true;

  const buttons = [...document.querySelectorAll<HTMLElement>('[data-btn-scene]')];
  if (!buttons.length) return;

  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (saveData) return;
  if (prefersReducedMotion()) Object.assign(BUTTON_SCENE, { speed: 0, hover: 1 });

  const start = () => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.unobserve(e.target);
          mount(e.target as HTMLElement);
        }
      },
      { rootMargin: '200px 0px' },
    );
    buttons.forEach((b) => io.observe(b));
  };

  // after load, on idle, like the backdrop scene
  const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 200));
  if (document.readyState === 'complete') idle(start, { timeout: 1500 } as never);
  else window.addEventListener('load', () => idle(start, { timeout: 1500 } as never), { once: true });
}
