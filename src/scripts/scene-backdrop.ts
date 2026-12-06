/**
 * Controls the fixed Unicorn backdrop once the scene is ready:
 *
 *  1. Pauses WebGL rendering whenever no [data-scene-window] section is on
 *     screen (solid sections cover the backdrop, so drawing it is wasted GPU).
 *  2. Keeps the "Liquid Logo" glass layer invisible in the hero and fades it
 *     in when a [data-liquid-logo] section scrolls into view, out on the way back.
 *
 * The glass logo is drawn by its optical properties, not by opacity (opacity on
 * an SDF pass fades the whole composite), so "fading" means tweening those
 * properties from 0 to their editor values.
 */
import { gsap, ScrollTrigger } from './motion';

type UnicornScene = {
  paused: boolean;
  setProp: (layer: string, prop: string, value: number) => UnicornScene;
};

// Layer id from the Unicorn editor (design "Hersom Hero 2027" -> "Liquid Logo").
const LIQUID_LOGO_ID = '327ff1a5-1052-44e4-95c0-25a953bd6016';

// Editor values = fully visible state. Update here if you retune the layer.
const LOGO_VISIBLE = {
  scale: 0.22,
  refraction: 0.01,
  curvature: 0.74,
  dispersion: 0.77,
  magnify: 0.45,
};

function applyLogo(scene: UnicornScene, p: number) {
  const v = LOGO_VISIBLE;
  // grows slightly as it sharpens; scale 0 at rest removes the last edge pixel
  scene.setProp(LIQUID_LOGO_ID, 'scale', p <= 0.001 ? 0 : v.scale * (0.8 + 0.2 * p));
  scene.setProp(LIQUID_LOGO_ID, 'refraction', v.refraction * p);
  scene.setProp(LIQUID_LOGO_ID, 'curvature', v.curvature * p);
  scene.setProp(LIQUID_LOGO_ID, 'dispersion', v.dispersion * p);
  scene.setProp(LIQUID_LOGO_ID, 'magnify', v.magnify * p);
}

function initLiquidLogo(scene: UnicornScene) {
  const state = { p: 0 };
  applyLogo(scene, 0);

  const section = document.querySelector<HTMLElement>('[data-liquid-logo]');
  if (!section) return;

  const tween = gsap.to(state, {
    p: 1,
    duration: 1.6,
    ease: 'hd.out',
    easeReverse: true,
    paused: true,
    onUpdate: () => applyLogo(scene, state.p),
  } as gsap.TweenVars);

  ScrollTrigger.create({
    trigger: section,
    start: section.dataset.liquidLogoStart ?? 'top 55%',
    end: 'bottom top',
    onEnter: () => tween.play(),
    onLeaveBack: () => tween.reverse(),
  });
}

function initRenderGate(scene: UnicornScene) {
  const windows = Array.from(document.querySelectorAll<HTMLElement>('[data-scene-window]'));
  if (!windows.length) return;

  const visible = new Set<Element>();
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((e) => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target)));
      scene.paused = visible.size === 0;
    },
    { rootMargin: '10% 0px' },
  );
  windows.forEach((w) => io.observe(w));
}

window.addEventListener(
  'unicorn:ready',
  (e) => {
    const scene = (e as CustomEvent<UnicornScene[]>).detail?.[0];
    if (!scene) return;
    initLiquidLogo(scene);
    initRenderGate(scene);
  },
  { once: true },
);
