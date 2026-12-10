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

// Editor values = fully visible logo. Update here if you retune the layer.
// (Its size is the logoScale variable, set by the Services ring.)
const LOGO_VISIBLE = {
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
  // size: the scene's logoScale variable, fitted to the Services ring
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

/**
 * Where the logo sits: the Services ring sends its centre every frame
 * (services.ts, `hd:services-ring`, viewport fractions). The scene's
 * `logoPos` variable takes canvas fractions; the backdrop fills the viewport.
 * The blur on the gradient rises while the section is up (`backdropBlur`).
 * Both are variables of the published scene; an older embed without them
 * keeps the logo centred and the blur as it is.
 */
const LOGO_POS_VAR = 'logoPos';
const BLUR_VAR = 'backdropBlur';
const BLUR_REST = 3.5; // the editor value: the hero look
const BLUR_SERVICES = 9;

// The logo's scale; services.ts works it out with the layout, as it places
// the ring and the copy round the logo.
const LOGO_SCALE_VAR = 'logoScale';

// The section sets the blur (--sv-blur in Services.astro): it
// arrives with the ring's centre.
let servicesBlur = BLUR_SERVICES;
let applyBlur: () => void = () => {};

type RingDetail = { x: number; y: number; scale: number; blur?: number };

function initLogoPosition(scene: UnicornScene) {
  if (!scene.getVariableDefinition?.(LOGO_POS_VAR)) return;
  const set = (name: string, v: unknown) => (scene.setVariable as (n: string, v: unknown) => UnicornScene).call(scene, name, v);
  const hasScale = !!scene.getVariableDefinition?.(LOGO_SCALE_VAR);
  let lx = -1;
  let ly = -1;
  let ls = -1;
  window.addEventListener('hd:services-ring', (e) => {
    const { x, y, scale: s, blur } = (e as CustomEvent<RingDetail>).detail;
    if (Math.abs(x - lx) > 0.0005 || Math.abs(y - ly) > 0.0005) {
      lx = x;
      ly = y;
      set(LOGO_POS_VAR, { type: 'Vec2', _x: x, _y: y });
    }
    if (blur !== undefined && blur !== servicesBlur) {
      servicesBlur = blur;
      applyBlur();
    }
    if (hasScale && Math.abs(s - ls) > 0.001) {
      ls = s;
      set(LOGO_SCALE_VAR, s);
    }
  });
}

function initLiquidLogo(scene: UnicornScene) {
  applyLogo(scene, 0);
  setLogoVisible(scene, false);
  initLogoPosition(scene);
  const hasBlur = !!scene.getVariableDefinition?.(BLUR_VAR);

  const section = document.querySelector<HTMLElement>('[data-liquid-logo]');
  if (!section) return;

  const state = { p: 0 };
  applyBlur = () => {
    if (hasBlur) scene.setVariable(BLUR_VAR, BLUR_REST + (servicesBlur - BLUR_REST) * state.p);
  };
  const tween = gsap.to(state, {
    p: 1,
    duration: 1.6,
    ease: 'hd.out',
    easeReverse: true,
    paused: true,
    onStart: () => setLogoVisible(scene, true),
    onUpdate: () => {
      applyLogo(scene, state.p);
      applyBlur();
    },
    onReverseComplete: () => setLogoVisible(scene, false),
  } as gsap.TweenVars);

  const start = section.dataset.liquidLogoStart ?? 'top 40%';
  ScrollTrigger.create({
    trigger: section,
    // the stage pins for a full screen: in as it arrives, out as it leaves
    start,
    end: 'bottom 60%',
    onEnter: () => tween.play(),
    onEnterBack: () => tween.play(),
    onLeave: () => tween.reverse(),
    onLeaveBack: () => tween.reverse(),
  });

  // The gradient comes in with the logo but stays on after it, through the
  // section marked [data-gradient-hold] (Tech Stack), and fades out as that
  // one leaves.
  const hold = document.querySelector<HTMLElement>('[data-gradient-hold]') ?? section;
  const gradient = gsap.to(layers, {
    section: 1,
    duration: 1.6,
    ease: 'hd.out',
    easeReverse: true,
    paused: true,
    onUpdate: () => applyLayers(),
  } as gsap.TweenVars);

  ScrollTrigger.create({
    trigger: section,
    start,
    endTrigger: hold,
    end: 'bottom 60%',
    onEnter: () => gradient.play(),
    onEnterBack: () => gradient.play(),
    onLeave: () => gradient.reverse(),
    onLeaveBack: () => gradient.reverse(),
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

/* ---------- 4. Explore swirl ---------- */

/**
 * While "Explore All" holds the middle of the screen (projects.ts sends
 * `hd:explore-swirl`), the scene's cursor wanders across the viewport on
 * its own, so its flow reacts as if someone were stirring it. The path is a
 * few sines with unrelated frequencies: smooth, never quite repeating, and
 * reshuffled each time it starts. The runtime copies `mouse.movePos`
 * (half-scale px within the scene) into the shaders every frame; writing it
 * here moves only the scene's cursor, never the site's own. It eases in and
 * out, then the real pointer takes over again.
 */
const SWIRL = {
  reach: 0.15, // how far from the centre it roams, of the viewport (0.5 = edges)
  speed: 0.55, // base sweeps per second; the mix of sines makes it vary
  curl: 0.07, // small loops on top of the sweep, of the viewport's short side
  open: 1, // seconds to ease in / out
};
// unrelated frequency ratios, so x and y never settle into a figure
const FX = [1, 2.13, 0.57];
const FY = [1.31, 0.79, 2.47];
const AMP = [0.55, 0.3, 0.15];

type MouseState = {
  movePos: { x: number; y: number };
  page: { x: number; y: number };
  movedInView: boolean;
};

const swirlState = { active: false, el: null as HTMLElement | null };
window.addEventListener('hd:explore-swirl', (e) => {
  const d = (e as CustomEvent<{ active: boolean; el: HTMLElement }>).detail;
  swirlState.active = d.active;
  swirlState.el = d.el;
  startSwirl?.();
});
let startSwirl: (() => void) | null = null;

function initExploreSwirl(scene: UnicornScene) {
  const mouse = (scene as unknown as { mouse?: MouseState }).mouse;
  if (!mouse || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const amount = { v: 0 }; // 0 = real pointer, 1 = full wander
  let time = 0;
  let phase = [0, 0, 0, 0, 0, 0];
  let running = false;

  const place = (x: number, y: number) => {
    mouse.movePos.x = 0.5 * x; // the backdrop is fixed, full screen
    mouse.movePos.y = 0.5 * y;
    mouse.page.x = x;
    mouse.page.y = y;
    mouse.movedInView = true;
  };
  const at = { x: 0, y: 0 };

  // the real pointer, to hand the scene back to it afterwards. The runtime's
  // own handler (bound earlier, so it runs first) writes the real position;
  // while swirling, put ours straight back so the flow never jumps.
  const real = { x: innerWidth / 2, y: innerHeight / 2, seen: false };
  addEventListener(
    'mousemove',
    (e) => {
      Object.assign(real, { x: e.clientX, y: e.clientY, seen: true });
      if (running) place(at.x, at.y);
    },
    { passive: true },
  );

  const tick = (_t: number, dtMs: number) => {
    const dt = Math.min(dtMs, 50) / 1000;
    time += dt * SWIRL.speed;
    const w = innerWidth, h = innerHeight;
    let nx = 0, ny = 0;
    for (let i = 0; i < 3; i++) {
      nx += AMP[i] * Math.sin(time * FX[i] * Math.PI + phase[i]);
      ny += AMP[i] * Math.sin(time * FY[i] * Math.PI + phase[3 + i]);
    }
    // small loops riding on the sweep: the stirring hand
    const curl = SWIRL.curl * Math.min(w, h);
    const a = time * Math.PI * 3.1;
    const tx = w / 2 + nx * SWIRL.reach * w + Math.cos(a) * curl;
    const ty = h / 2 + ny * SWIRL.reach * h + Math.sin(a) * curl;
    // from wherever the pointer is, out onto the path and back
    const k = amount.v;
    at.x = real.x + (tx - real.x) * k;
    at.y = real.y + (ty - real.y) * k;
    place(at.x, at.y);
    if (!swirlState.active && k <= 0.001) {
      gsap.ticker.remove(tick);
      running = false;
      if (!real.seen) {
        // no pointer (touch, or it never moved): rest at the centre again
        mouse.movePos.x = 0.25 * innerWidth;
        mouse.movePos.y = 0.25 * innerHeight;
      }
    }
  };

  startSwirl = () => {
    gsap.to(amount, { v: swirlState.active ? 1 : 0, duration: SWIRL.open, ease: 'hd.inOut', overwrite: true });
    if (swirlState.active && !running) {
      running = true;
      time = 0;
      phase = phase.map(() => Math.random() * Math.PI * 2); // a new path each time
      gsap.ticker.add(tick);
    }
  };
  if (swirlState.active) startSwirl();
}

/* ---------- boot ---------- */

function boot(scene: UnicornScene) {
  initHeroLayers(scene);
  initLiquidLogo(scene);
  initFooterGlow();
  initExploreSwirl(scene);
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
