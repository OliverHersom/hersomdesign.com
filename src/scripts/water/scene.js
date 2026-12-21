/**
 * The water channel (from the arch-water-site project), as a scene the
 * portal shows (portal-world.ts): a calm channel under a blue-to-white sky,
 * pastel pink hills swaying either side, blossom drifting, and at the end
 * wide stairs rising out of the water.
 *
 * Here it doesn't take its own input or draw to the screen: the portal
 * gives it how far down the channel to be (0..1, from the page's scroll)
 * and the pointer, and reads the finished frame from `output()`.
 * Every setting lives in ./config.js.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

import * as config from './config.js';
import { createSky } from './world/sky.js';
import { createWater } from './world/water.js';
import { createTerrain } from './world/terrain.js';
import { createGrass } from './world/grass.js';
import { createPost } from './world/post.js';
import { createFinale } from './world/finale.js';
import { createTrail } from './world/trail.js';
import { bakeHeightmap } from './world/heightmap.js';
import { createPetals } from './world/petals.js';
import { clamp, damp, smoothstep } from './utils/math.js';
import { pickSurface } from './utils/terrainHeight.js';

/** let the browser draw a frame between the heavier steps of building */
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

/**
 * Builds the scene on the portal's renderer. Returns:
 *  - update(progress, pointer, time, dt): progress 0..1 down the channel;
 *    pointer in -1..1 (null when there is none, e.g. touch)
 *  - render(): draws the frame into the scene's own target
 *  - output(): that frame's texture, tone mapped and in display colours
 *  - setSize(width, height, pixelRatio)
 */
export async function createWaterScene(renderer, { width, height, pixelRatio }) {
  let dpr = pixelRatio;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(config.palette.fog, config.fog.near, config.fog.far);
  const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);

  // soft, clean daylight: bright sky fill + a gentle key from over the viewer's shoulder
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#f3f5fa', '#f0dde7', 1.7));
  const key = new THREE.DirectionalLight('#fffaf4', 1.4);
  key.position.copy(config.keyLightDirection).multiplyScalar(100);
  scene.add(key);

  const sky = createSky({ palette: config.palette, sunDirection: config.sunDirection, ...config.clouds });
  scene.add(sky.mesh);

  // cursor wave simulations: one for the water wake, one for pushing the grass
  const trail = createTrail(renderer, config.trail);
  const grassPush = createTrail(renderer, config.grassPush);
  await nextFrame();

  const water = createWater({
    pixelRatio: dpr,
    swell: config.finale.wave,
    trail: { center: trail.center, size: trail.size, resolution: trail.resolution, strength: config.trail.strength },
    palette: config.palette,
    sunDirection: config.sunDirection,
    fog: config.fog,
    wind: config.wind,
    settings: config.water,
  });
  scene.add(water.mesh);

  // the hills fall away into open water a little behind the landing platform
  const { finale: F, path } = config;
  const openZ = F.z + F.steps.center[1] - F.openSeaAfter;
  const heightmap = bakeHeightmap(renderer, { terrain: config.terrain, openZ });
  const terrain = createTerrain({ palette: config.palette, settings: config.terrain, heightmap, openZ });
  scene.add(terrain.mesh);
  await nextFrame();

  const grass = createGrass({
    palette: config.palette,
    sunDirection: config.sunDirection,
    fog: config.fog,
    wind: config.wind,
    terrain: config.terrain,
    settings: config.grass,
    push: config.grassPush,
    heightmap,
    openZ,
  });
  scene.add(grass.mesh);
  // the reflection is blurred and rippled, so a fraction of the blades is plenty there
  water.wrapReflection(
    () => (grass.mesh.geometry.instanceCount = Math.round(config.grass.count * config.render.reflectionGrass)),
    () => (grass.mesh.geometry.instanceCount = config.grass.count),
  );

  let lastTime = 0;
  let finale = createFinale({ palette: config.palette, settings: config.finale, pathLength: path.length });
  scene.add(finale.group, finale.arcades);

  // The way out (config.finale.exit): a disc drawn only into a mask of its own,
  // hidden by the platforms and arches standing in front of it. The portal
  // pass turns the mask into a hole with a rim.
  const OCCLUDE = 2;
  const EXIT = 3;
  const occluders = (f) => [f.group, f.arcades].forEach((g) => g.traverse((o) => o.isMesh && o.layers.enable(OCCLUDE)));
  occluders(finale);
  const exitDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1, 128),
    new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, side: THREE.DoubleSide }),
  );
  exitDisc.layers.set(EXIT);
  exitDisc.frustumCulled = false;
  scene.add(exitDisc);
  const exitTarget = new THREE.WebGLRenderTarget(1, 1);
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  const exitFrom = new THREE.Vector3();
  const exitTo = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const sizeExit = () =>
    exitTarget.setSize(Math.max(1, Math.round((camera.aspect * height * dpr) / 2)), Math.max(1, Math.round((height * dpr) / 2)));
  sizeExit();
  const petals = createPetals({ settings: config.petals, fog: config.fog, palette: config.palette });
  scene.add(petals.mesh);
  await nextFrame();

  // tone mapping, then the lens pass; the result stays in the composer's
  // buffer for the portal to show
  const post = createPost(renderer, scene, camera, config.post);
  post.composer.renderToScreen = false;
  post.setSize(width, height, dpr);

  const state = {
    travel: 0,
    pointer: new THREE.Vector2(),
    pointerSmooth: new THREE.Vector2(),
  };
  const raycaster = new THREE.Raycaster();
  const look = new THREE.Vector3();
  const sway = new THREE.Vector2(); // the pointer, damped for the camera
  let lastPointer = null;

  // the cursor steers two lagging brushes: over water it drags a wake,
  // over the hills it pushes a wave through the grass
  function poke() {
    raycaster.setFromCamera(state.pointer, camera);
    const hit = pickSurface(raycaster.ray, config.terrain.channel, openZ, config.terrain.hillHeight, config.terrain.beach, config.terrain.beachVary);
    if (!hit) {
      trail.release();
      grassPush.release();
    } else if (hit.onLand) {
      grassPush.setTarget(hit.point);
      trail.release();
    } else {
      trail.setTarget(hit.point);
      grassPush.release();
    }
  }

  return {
    scene,
    camera,
    setSize(w, h, ratio) {
      dpr = ratio;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      post.setSize(w, h, dpr);
      height = h;
      sizeExit();
      water.resize(dpr);
    },
    update(progress, pointer, time, dt, steer = 1) {
      // glide down the channel: the page's scroll already moves smoothly,
      // so the travel only eases a little after it
      const target = clamp(progress, 0, 1) * path.length;
      state.travel = damp(state.travel, target, 6, dt);
      if (pointer) {
        state.pointer.set(pointer.x, pointer.y);
        if (!lastPointer || lastPointer.x !== pointer.x || lastPointer.y !== pointer.y) {
          lastPointer = { x: pointer.x, y: pointer.y };
          poke();
        }
      } else if (lastPointer) {
        lastPointer = null;
        trail.release();
        grassPush.release();
      }
      sway.copy(state.pointer).multiplyScalar(steer);
      state.pointerSmooth.lerp(sway, 1 - Math.exp(-2.5 * dt));

      // the camera glides down the middle of the channel, gently bobbing,
      // and lifts a little at the end so you look down onto the stairs
      const z = path.startZ - state.travel;
      const lift = smoothstep(path.length - 70, path.length, state.travel) * path.endLift;
      camera.position.set(
        state.pointerSmooth.x * 0.6,
        path.height + lift + Math.sin(time * 0.6) * 0.04 + state.pointerSmooth.y * 0.2,
        z,
      );
      // (portal-world.ts keeps the mission statement on this sightline: LOOK_RISE)
      look.set(state.pointerSmooth.x * 5, path.height + 0.9 + lift * 0.6 + state.pointerSmooth.y * 2, z - path.lookAhead);
      camera.lookAt(look);

      sky.update(time, camera);
      petals.update(time, camera);
      trail.update(camera, dt);
      grassPush.update(camera, dt);
      lastTime = time;
      finale.update(state.travel, time);
      water.update(time, trail, finale.water);
      grass.update(time, camera.position.z, grassPush);
    },
    render(time) {
      post.render(time);
    },
    output() {
      return post.composer.readBuffer.texture;
    },
    /**
     * The way out at k (0 → 1): places the disc and renders its mask (white
     * where it shows, hidden behind the platforms and arches). Call after
     * update(). Returns the mask, or null while k is 0.
     */
    exit(k) {
      if (k <= 0) return null;
      const F = config.finale;
      const E = F.exit;
      const S = F.steps;
      const scale = S.scale ?? 1;
      // starts behind the back of the bottom platform, above the stack
      exitFrom.set(S.center[0], E.y, F.z + S.center[1] * scale - S.radius * scale - E.behind);
      camera.getWorldDirection(forward);
      exitTo.copy(camera.position).addScaledVector(forward, camera.near * 4);
      const along = Math.pow(k, E.approach);
      exitDisc.position.lerpVectors(exitFrom, exitTo, along);
      const dist = Math.max(camera.near * 4, exitDisc.position.distanceTo(camera.position));
      exitDisc.scale.setScalar(dist * E.cover * Math.pow(k, E.grow) + 1e-4);
      exitDisc.quaternion.copy(camera.quaternion);
      exitDisc.updateMatrixWorld();

      const prevTarget = renderer.getRenderTarget();
      const prevAuto = renderer.autoClear;
      const prevLayers = camera.layers.mask;
      const prevBg = scene.background;
      scene.background = null;
      renderer.autoClear = false;
      renderer.setRenderTarget(exitTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      // what stands in front: depth only (unless it floats over everything)
      if (E.occlude) {
        camera.layers.set(OCCLUDE);
        scene.overrideMaterial = depthOnly;
        renderer.render(scene, camera);
      }
      // then the disc, where nothing covers it
      scene.overrideMaterial = null;
      camera.layers.set(EXIT);
      renderer.render(scene, camera);
      camera.layers.mask = prevLayers;
      scene.background = prevBg;
      renderer.autoClear = prevAuto;
      renderer.setRenderTarget(prevTarget);
      return exitTarget.texture;
    },
    /** Rebuild the platforms and arches from config.finale (used by the dev slider panel). */
    rebuildFinale() {
      scene.remove(finale.group, finale.arcades);
      const materials = new Set();
      [finale.group, finale.arcades].forEach((g) =>
        g.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) materials.add(o.material);
        }),
      );
      materials.forEach((m) => m.dispose());
      finale = createFinale({ palette: config.palette, settings: config.finale, pathLength: path.length });
      occluders(finale);
      scene.add(finale.group, finale.arcades);
      finale.update(state.travel, lastTime);
    },
  };
}
