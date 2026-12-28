/**
 * The end of a case page (CaseNext.astro): while it is on screen, the
 * backdrop scene's cursor circles the next project's picture in an endless
 * oval, instead of following the visitor's pointer.
 *
 * The runtime copies `mouse.movePos` (half-scale px within the scene) into the
 * shaders every frame, so writing it moves only the scene's effect, never the
 * site's own cursor (the home page's Explore swirl works the same way:
 * scene-backdrop.ts). It eases out onto the oval, and back to the pointer when
 * the visitor scrolls up again.
 *
 * The scene paints one short stroke per frame, from the cursor's last place to
 * its present one, and every point fades within a second (the trail setting in
 * Unicorn Studio). So the tail's length comes from the pace: a quick lap draws
 * a long one. The strokes only set the brightness: each starts a touch further
 * back than the last frame, and long ones swell the light into a blob.
 */
import { gsap, prefersReducedMotion, ScrollTrigger } from './motion';

const ORBIT = {
  lap: 3, // seconds for one round (quicker: longer tail)
  gap: 0.14, // how far outside the picture it runs, of the screen's short side
  edge: 0.04, // how close to the screen's edge it may come, of the short side
  open: 1.2, // seconds to ease in / out
  stroke: 0.1, // how far back along the oval each stroke starts, seconds (longer: brighter, but soon a blob; a slower lap needs more)
};

type Mouse = {
  movePos: { x: number; y: number };
  page: { x: number; y: number };
  movedInView: boolean;
};
type Plane = { uniforms?: { previousMousePos?: { value: { x: number; y: number } } } };
type Scene = {
  element?: HTMLElement;
  mouse?: Mouse;
  /** the runtime's own step before a layer is drawn: writes the cursor's last and present place */
  setEffectPlaneUniforms?: (plane: Plane, layer: unknown) => unknown;
};

function start(section: HTMLElement, frame: HTMLElement, scene: Scene, mouse: Mouse) {
  const amount = { v: 0 }; // 0 = the real pointer, 1 = the oval
  let angle = -Math.PI / 2; // from the top, clockwise
  let active = false;
  let running = false;
  const at = { x: 0, y: 0 };
  const tail = { x: 0, y: 0 }; // where the stroke to `at` starts
  const real = { x: innerWidth / 2, y: innerHeight / 2 };

  const place = () => {
    // the backdrop is fixed and fills the screen
    mouse.movePos.x = 0.5 * at.x;
    mouse.movePos.y = 0.5 * at.y;
    mouse.page.x = at.x;
    mouse.page.y = at.y;
    mouse.movedInView = true;
  };

  // the runtime's own handler runs first and writes the real position: while
  // circling, put ours straight back, so the effect never jumps
  addEventListener(
    'mousemove',
    (e) => {
      real.x = e.clientX;
      real.y = e.clientY;
      if (running) place();
    },
    { passive: true },
  );

  const tick = (_t: number, dtMs: number) => {
    angle = (angle + ((Math.min(dtMs, 50) / 1000) * Math.PI * 2) / ORBIT.lap) % (Math.PI * 2);
    const box = frame.getBoundingClientRect();
    const short = Math.min(innerWidth, innerHeight);
    const gap = ORBIT.gap * short;
    const edge = ORBIT.edge * short;
    // around the picture as it grows, but never off the screen
    const rx = Math.min(box.width / 2 + gap, innerWidth / 2 - edge);
    const ry = Math.min(box.height / 2 + gap, innerHeight / 2 - edge);
    const put = (to: { x: number; y: number }, a: number) => {
      const x = box.left + box.width / 2 + Math.cos(a) * rx;
      const y = box.top + box.height / 2 + Math.sin(a) * ry;
      to.x = real.x + (x - real.x) * amount.v;
      to.y = real.y + (y - real.y) * amount.v;
    };
    put(at, angle);
    put(tail, angle - (ORBIT.stroke / ORBIT.lap) * Math.PI * 2);
    place();
    if (!active && amount.v <= 0.001) {
      gsap.ticker.remove(tick);
      running = false;
    }
  };

  const write = scene.setEffectPlaneUniforms;
  if (write) {
    scene.setEffectPlaneUniforms = function (plane, layer) {
      const result = write.call(this, plane, layer);
      const last = plane.uniforms?.previousMousePos?.value;
      if (running && last) {
        // shares of the screen, y up
        last.x = tail.x / innerWidth;
        last.y = 1 - tail.y / innerHeight;
      }
      return result;
    };
  }

  const toggle = (on: boolean) => {
    active = on;
    gsap.to(amount, { v: on ? 1 : 0, duration: ORBIT.open, ease: 'power2.inOut', overwrite: true });
    if (on && !running) {
      running = true;
      gsap.ticker.add(tick);
    }
  };

  // on as the picture starts to come in at the bottom of the screen
  ScrollTrigger.create({ trigger: section, start: 'top 65%', end: 'max', onToggle: (self) => toggle(self.isActive) });
}

export function initCaseOrbit(section: HTMLElement) {
  const frame = section.querySelector<HTMLElement>('[data-next-frame]');
  if (!frame || prefersReducedMotion()) return;
  window.addEventListener(
    'unicorn:ready',
    (e) => {
      // the button scenes share the runtime: pick the backdrop by its element
      const scenes = (e as CustomEvent<Scene[]>).detail ?? [];
      const scene = scenes.find((s) => s.element?.closest('.case-backdrop'));
      if (scene?.mouse) start(section, frame, scene, scene.mouse);
    },
    { once: true },
  );
}
