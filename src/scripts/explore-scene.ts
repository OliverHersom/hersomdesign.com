/**
 * The Explore scene (components/ExploreScene.astro): a fixed Unicorn scene
 * that is on screen from "Explore All" to just before the portal.
 *
 *  in:  desktop, when "Explore All" swaps in (projects.ts sends
 *       hd:explore-swirl); phones (no pinned heading), when the
 *       projects' button scrolls in
 *  out: when the portal section's top reaches OUT_AT, a little before it
 *       opens (portal.ts PORTAL_START is 'top 60%')
 *
 * The scene is paused whenever it is fully hidden.
 */
import { gsap, ScrollTrigger } from './motion';

const FADE_IN = 1.2; // s
const FADE_OUT = 0.8; // s
const OUT_AT = 'top 90%';

type Scene = { element?: HTMLElement; paused?: boolean };

const layer = document.querySelector<HTMLElement>('[data-explore-scene]');

if (layer) {
  let scene: Scene | null = null;
  let explored = false; // reached "Explore All"
  let pastPortal = false; // reached the portal
  let shown = false;

  const setPaused = (p: boolean) => {
    if (scene) scene.paused = p;
  };

  const update = () => {
    const show = explored && !pastPortal;
    if (show === shown) return;
    shown = show;
    if (show) {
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

  // desktop: the pinned heading turning into "Explore All"
  window.addEventListener('hd:explore-swirl', (e) => {
    const { active, el } = (e as CustomEvent<{ active: boolean; el: HTMLElement }>).detail;
    if (active) explored = true;
    // back above the swap: "Recent Work" again
    else if (el?.getAttribute('aria-hidden') === 'true') explored = false;
    update();
  });
  // the swirl can already be off when the heading swaps back (cards in the
  // way), so also watch the heading itself while the projects are pinned
  const stage = document.querySelector('[data-work-stage]');
  const titleB = document.querySelector('[data-work-title-b]');
  if (stage && titleB) {
    const recheck = () => {
      if (explored && titleB.getAttribute('aria-hidden') === 'true') {
        explored = false;
        update();
      }
    };
    ScrollTrigger.create({ trigger: stage, start: 'top top', end: 'bottom bottom', onUpdate: recheck, onLeaveBack: recheck });
  }

  // phones: no pinned heading, so go by the button under the projects
  if (!window.matchMedia('(min-width: 861px)').matches) {
    const cta = document.querySelector('[data-work-cta]');
    if (cta)
      ScrollTrigger.create({
        trigger: cta,
        start: 'top 85%',
        onEnter: () => ((explored = true), update()),
        onLeaveBack: () => ((explored = false), update()),
      });
  }

  const portal = document.querySelector('[data-portal]');
  if (portal)
    ScrollTrigger.create({
      trigger: portal,
      start: OUT_AT,
      onEnter: () => ((pastPortal = true), update()),
      onLeaveBack: () => ((pastPortal = false), update()),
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
