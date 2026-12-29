import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import vertexShader from '../shaders/post.vert.glsl?raw';
import fragmentShader from '../shaders/trail.frag.glsl?raw';

/**
 * Mouse wake on the water.
 * A ping-pong wave simulation on a square grid lying on the water, centred a little
 * ahead of the camera and moving with it. The pointer drags a line through it each
 * frame; the water shader samples the result and bends its surface normal.
 */
export function createTrail(renderer, settings) {
  const res = settings.resolution;
  const opts = {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
  };
  let read = new THREE.WebGLRenderTarget(res, res, opts);
  let write = new THREE.WebGLRenderTarget(res, res, opts);
  for (const rt of [read, write]) {
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
  }
  renderer.setRenderTarget(null);

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    defines: settings.stiffness ? { LEAN: 1 } : {}, // springs (the grass) instead of waves (the water)
    uniforms: {
      uStep: { value: 1 / (settings.simRate ?? 60) },
      uStiffness: { value: settings.stiffness ?? 0 },
      uDrag: { value: settings.drag ?? 0 },
      uPrev: { value: null },
      uTexel: { value: new THREE.Vector2(1 / res, 1 / res) },
      uShift: { value: new THREE.Vector2() },
      uA: { value: new THREE.Vector2() },
      uB: { value: new THREE.Vector2() },
      uRadius: { value: settings.radius / settings.size },
      uForce: { value: 0 },
      uDamping: { value: settings.damping ?? 1 },
    },
  });
  const quad = new FullScreenQuad(material);

  const center = new THREE.Vector2(); // world xz of the grid centre
  const lastCenter = new THREE.Vector2();
  let initialised = false;
  let used = false; // nothing to simulate until a mouse first touches it (never, on phones)
  let accumulator = 0;
  const STEP = 1 / (settings.simRate ?? 60); // fixed simulation rate, independent of screen refresh rate

  // pointer path accumulated between frames (world xz)
  const segStart = new THREE.Vector2();
  const segEnd = new THREE.Vector2();
  let pending = 0;

  // The brush lags behind the cursor, which makes the wake trail softly behind it
  const brush = { active: false, pos: new THREE.Vector3(), target: new THREE.Vector3(), prev: new THREE.Vector3() };

  function addSegment(p0, p1, amount) {
    if (!pending) segStart.set(p0.x, p0.z);
    segEnd.set(p1.x, p1.z);
    pending = Math.min(1, pending + amount);
  }

  const toUv = (world, out) => out.set((world.x - center.x) / settings.size + 0.5, (world.y - center.y) / settings.size + 0.5);

  return {
    center,
    size: settings.size,
    resolution: res,
    get texture() {
      return read.texture;
    },
    get target() {
      return read;
    },

    /** The cursor is over this surface at world point p. */
    setTarget(p) {
      if (!brush.active || brush.pos.distanceTo(p) > (settings.jump ?? 8)) brush.pos.copy(p); // jump, don't streak
      brush.target.copy(p);
      brush.active = true;
      used = true;
    },
    /** The cursor left this surface. */
    release() {
      brush.active = false;
    },

    /** middle: x of the river that far ahead, where the grid is centred */
    update(camera, dt, middle = camera.position.x) {
      if (!used) {
        center.set(middle, camera.position.z - settings.ahead);
        return;
      }
      // move the lagging brush and draw its path into the simulation
      if (brush.active) {
        brush.prev.copy(brush.pos);
        const lag = settings.lag ?? 0;
        if (lag > 0) brush.pos.lerp(brush.target, 1 - Math.exp(-lag * dt));
        else brush.pos.copy(brush.target); // no delay: follow the cursor exactly
        const moved = brush.pos.distanceTo(brush.prev);
        if (moved > 1e-4 && dt > 0) addSegment(brush.prev, brush.pos, Math.min(moved / dt / 5, 1));
      }

      accumulator = Math.min(accumulator + dt, STEP * 4);
      // no step due yet (high-refresh screens): keep the grid shift and pointer input for the next one
      if (accumulator < STEP && initialised) return;

      center.set(middle, camera.position.z - settings.ahead);
      if (!initialised) {
        lastCenter.copy(center);
        initialised = true;
      }
      const u = material.uniforms;
      u.uShift.value.set((center.x - lastCenter.x) / settings.size, (center.y - lastCenter.y) / settings.size);
      lastCenter.copy(center);

      if (pending > 0) {
        toUv(segStart, u.uA.value);
        toUv(segEnd, u.uB.value);
        u.uForce.value = settings.force * pending;
        segStart.copy(segEnd); // next frame's line continues from here
        pending = 0;
      } else {
        u.uForce.value = 0;
      }

      const prevTarget = renderer.getRenderTarget();
      let first = true;
      while (accumulator >= STEP) {
        accumulator -= STEP;
        u.uPrev.value = read.texture;
        renderer.setRenderTarget(write);
        quad.render(renderer);
        [read, write] = [write, read];
        if (first) {
          // only the first step of a frame shifts the grid / applies the pointer
          u.uShift.value.set(0, 0);
          u.uForce.value = 0;
          first = false;
        }
      }
      renderer.setRenderTarget(prevTarget);
    },
  };
}
