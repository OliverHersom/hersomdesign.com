/**
 * Drives the fixed, always-visible Unicorn backdrop (100vw x 100vh) on scroll:
 *
 *  1. Hero layers: the circles/shapes fade out as the hero scrolls away, so
 *     past the hero only the background, flow field, blur and light trail
 *     remain. Driven by the scene variable `heroLayers` (bound in the editor to
 *     every shape's opacity). Until a scene with that variable is published,
 *     a fallback fades the shapes that expose a live opacity uniform and
 *     hides the rest once faded.
 *
 *  2. Liquid Logo: hidden (layer visibility off) until a [data-liquid-logo]
 *     section scrolls in, then its glass optics tween up from 0. The layer is
 *     drawn by its optics, not its opacity: opacity on an SDF pass fades the
 *     whole composite.
 */
import { gsap, ScrollTrigger } from './motion';

type Layer = {
  id: string;
  layerName: string;
  layerType: string;
  visible: boolean;
  getPlanes: () => { uniforms?: Record<string, unknown> }[];
};

type UnicornScene = {
  element?: HTMLElement;
  layers: Layer[];
  getLayer: (id: string) => Layer | null;
  setProp: (layer: string, prop: string, value: number) => UnicornScene;
  setVariable: (name: string, value: number) => UnicornScene;
  getVariableDefinition?: (name: string) => unknown;
  applyLayerVisibility: () => void;
};

// Layer id from the Unicorn editor (design "Hersom Hero 2027" -> "Liquid Logo").
const LIQUID_LOGO_ID = '327ff1a5-1052-44e4-95c0-25a953bd6016';
const HERO_LAYERS_VAR = 'heroLayers';

// Editor values = fully visible logo (scale reduced from the editor's 0.22 to
// leave the larger Services list room). Update here if you retune the layer.
const LOGO_VISIBLE = {
  scale: 0.16,
  refraction: 0.01,
  curvature: 0.74,
  dispersion: 0.77,
  magnify: 0.45,
};

/* ---------- 1. Hero layers ---------- */

function heroLayerSetter(scene: UnicornScene): (p: number) => void {
  if (scene.getVariableDefinition?.(HERO_LAYERS_VAR)) {
    return (p) => scene.setVariable(HERO_LAYERS_VAR, p);
  }

  // Fallback for a published scene without the variable.
  const shapes = scene.layers.filter((l) => l.layerType === 'shape');
  const live = shapes.filter((l) => l.getPlanes().some((pl) => pl.uniforms && 'opacity' in pl.uniforms));
  let hidden = false;
  return (p) => {
    live.forEach((l) => scene.setProp(l.id, 'opacity', p));
    const hide = p < 0.04;
    if (hide !== hidden) {
      hidden = hide;
      shapes.forEach((l) => (l.visible = !hide));
      scene.applyLayerVisibility();
    }
  };
}

/**
 * The gradient shapes show while the hero is up, come back with the Liquid
 * Logo section (Figma "Services": the logo floats in the gradient) and again
 * for the footer. All drive one value: whichever wants more of it wins.
 */
const layers = { hero: 1, section: 0, footer: 0 };
let applyLayers: () => void = () => {};

/**
 * Footer glow: the shapes are authored in the top part of the frame; for the
 * footer each one is mirrored to the bottom (top -> 1 - top - height) and
 * rises into place as it fades in. They are only moved while the footer is
 * the one asking for them, so the hero and Services keep their layout.
 */
const FOOTER_RISE = 0.25; // of the frame: how far below its spot a shape starts
const FOOTER_REACH = 0.18; // how high the glow reaches, of the mirrored layout (1 = full mirror)
// Packed into the bottom band the additive shapes stack up and glow brighter
// than in the hero, so the footer asks for less of them.
const FOOTER_STRENGTH = 0.5;

function footerShapes(scene: UnicornScene) {
  const shapes = scene.layers
    .filter((l) => l.layerType === 'shape')
    .map((l) => {
      const u = l.getPlanes()[0]?.uniforms as Record<string, { value?: number } | number> | undefined;
      const read = (k: string) => {
        const x = u?.[k];
        return typeof x === 'number' ? x : (x?.value ?? NaN);
      };
      const top = read('top');
      let h = read('height');
      if (!(h > 0 && h <= 1.5)) h = 0.3; // a shape sized in px, not frame units
      // mirrored, then pulled down so it reaches FOOTER_REACH as high
      return { id: l.id, top, bottom: 1 - (top + h) * FOOTER_REACH };
    })
    .filter((s) => Number.isFinite(s.top));

  let placed: 'top' | 'bottom' = 'top';
  return (p: number, footerLeads: boolean) => {
    if (footerLeads) {
      placed = 'bottom';
      shapes.forEach((s) => scene.setProp(s.id, 'top', s.bottom + (1 - p) * FOOTER_RISE));
    } else if (placed === 'bottom') {
      placed = 'top';
      shapes.forEach((s) => scene.setProp(s.id, 'top', s.top));
    }
  };
}

function initHeroLayers(scene: UnicornScene) {
  const set = heroLayerSetter(scene);
  const placeShapes = footerShapes(scene);
  applyLayers = () => {
    const other = Math.max(layers.hero, layers.section);
    placeShapes(layers.footer, layers.footer > other);
    set(Math.max(other, layers.footer * FOOTER_STRENGTH));
  };
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!hero) return;
  const state = layers;

  gsap.to(state, {
    hero: 0,
    ease: 'none',
    onUpdate: applyLayers,
    scrollTrigger: {
      trigger: hero,
      start: 'top top',
      end: 'bottom 20%',
      scrub: true,
    },
  });
}

/* ---------- 2. Liquid Logo ---------- */

function applyLogo(scene: UnicornScene, p: number) {
  const v = LOGO_VISIBLE;
  scene.setProp(LIQUID_LOGO_ID, 'scale', v.scale * (0.8 + 0.2 * p));
  scene.setProp(LIQUID_LOGO_ID, 'refraction', v.refraction * p);
  scene.setProp(LIQUID_LOGO_ID, 'curvature', v.curvature * p);
  scene.setProp(LIQUID_LOGO_ID, 'dispersion', v.dispersion * p);
  scene.setProp(LIQUID_LOGO_ID, 'magnify', v.magnify * p);
}

function setLogoVisible(scene: UnicornScene, visible: boolean) {
  const layer = scene.getLayer(LIQUID_LOGO_ID);
  if (!layer || layer.visible === visible) return;
  layer.visible = visible;
  scene.applyLayerVisibility();
}

function initLiquidLogo(scene: UnicornScene) {
  applyLogo(scene, 0);
  setLogoVisible(scene, false);

  const section = document.querySelector<HTMLElement>('[data-liquid-logo]');
  if (!section) return;

  const state = { p: 0 };
  const tween = gsap.to(state, {
    p: 1,
    duration: 1.6,
    ease: 'hd.out',
    easeReverse: true,
    paused: true,
    onStart: () => setLogoVisible(scene, true),
    onUpdate: () => {
      applyLogo(scene, state.p);
      layers.section = state.p;
      applyLayers();
    },
    onReverseComplete: () => setLogoVisible(scene, false),
  } as gsap.TweenVars);

  ScrollTrigger.create({
    trigger: section,
    start: section.dataset.liquidLogoStart ?? 'top 55%',
    end: 'bottom 45%',
    onEnter: () => tween.play(),
    onEnterBack: () => tween.play(),
    onLeave: () => tween.reverse(),
    onLeaveBack: () => tween.reverse(),
  });
}

/* ---------- 3. Footer glow ---------- */

/** fades in with the wordmark's letters: the same box and the same point as
 *  their rise (RISE.start in footer.ts) */
const GLOW_START = 'top 92%';

function initFooterGlow() {
  const mark = document.querySelector<HTMLElement>('[data-footer-mark]');
  if (!mark) return;

  const tween = gsap.to(layers, {
    footer: 1,
    duration: 1.8,
    ease: 'hd.out',
    easeReverse: true,
    paused: true,
    onUpdate: () => applyLayers(),
  } as gsap.TweenVars);

  ScrollTrigger.create({
    trigger: mark,
    start: GLOW_START,
    onEnter: () => tween.play(),
    onLeaveBack: () => tween.reverse(),
  });
}

/* ---------- boot ---------- */

function boot(scene: UnicornScene) {
  initHeroLayers(scene);
  initLiquidLogo(scene);
  initFooterGlow();
}

window.addEventListener(
  'unicorn:ready',
  (e) => {
    // The button scenes (scripts/button-scene.ts) share the runtime and can
    // start first, so pick the backdrop by its element, never by order.
    const scenes = (e as CustomEvent<UnicornScene[]>).detail ?? [];
    const scene = scenes.find((s) => s.element?.closest('[data-unicorn-wrap]'));
    if (scene) boot(scene);
  },
  { once: true },
);
