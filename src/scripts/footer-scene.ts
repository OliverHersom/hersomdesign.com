/**
 * The footer scene (components/FooterScene.astro): a fixed Unicorn scene,
 * seen only through the footer's wordmark. It fades in as the wordmark's
 * letters rise in (the same point as their rise, RISE.start in footer.ts)
 * and out again when scrolling back up, and is paused whenever it is fully
 * hidden.
 */
import { gsap, ScrollTrigger } from './motion';

const FADE_IN = 1.2; // s
const FADE_OUT = 0.6; // s
const IN_AT = 'top 92%'; // the wordmark's top this far down the screen

type Scene = { element?: HTMLElement; paused?: boolean };

const layer = document.querySelector<HTMLElement>('[data-footer-scene]');
const mark = document.querySelector<HTMLElement>('[data-footer-mark]');

if (layer && mark) {
  let scene: Scene | null = null;
  let shown = false;

  const setPaused = (p: boolean) => {
    if (scene) scene.paused = p;
  };

  const show = (on: boolean) => {
    if (on === shown) return;
    shown = on;
    if (on) {
      setPaused(false);
      gsap.to(layer, { autoAlpha: 1, duration: FADE_IN, ease: 'power2.out', overwrite: true });
    } else {
      gsap.to(layer, {
        autoAlpha: 0,
        duration: FADE_OUT,
        ease: 'power2.in',
        overwrite: true,
        onComplete: () => setPaused(true),
      });
    }
  };

  ScrollTrigger.create({
    trigger: mark,
    start: IN_AT,
    onEnter: () => show(true),
    onLeaveBack: () => show(false),
    onRefresh: (st) => show(st.progress > 0 || st.isActive),
  });

  window.addEventListener(
    'unicorn:ready',
    (e) => {
      const scenes = (e as CustomEvent<Scene[]>).detail ?? [];
      scene = scenes.find((s) => s.element && layer.contains(s.element)) ?? null;
      setPaused(!shown);
    },
    { once: true },
  );
}
