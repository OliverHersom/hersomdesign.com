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
import { loadCat } from './world/cat.js';
import { createTrail } from './world/trail.js';
import { bakeHeightmap } from './world/heightmap.js';
import { createPetals } from './world/petals.js';
import { clamp, damp, smoothstep } from './utils/math.js';
import { easedRiverX, pickSurface, riverX } from './utils/terrainHeight.js';

/** let the browser draw a frame between the heavier steps of building */
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

/**
 * Builds the scene on the portal's renderer. Returns:
 *  - update(progress, pointer, time, dt): progress 0..1 down the channel;
 *    pointer in -1..1 (null when there is none, e.g. touch)
 *  - render(): draws the frame into the scene's own target
 *  - output(): that frame's texture, tone mapped and in display colours
 *  - setQuality(level): how much is drawn (config.render.levels), before setSize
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
    share: matchMedia('(pointer: coarse)').matches ? config.grass.touch : 1,
    push: config.grassPush,
    heightmap,
    openZ,
  });
  scene.add(grass.mesh);
  // the reflection is blurred and rippled, so a fraction of the blades is plenty there
  let level = config.render.levels[0];
  let picture = 0;
  water.wrapReflection(
    // on the lighter levels every other picture will do. Never for the silver
    // ball's snapshot: three's Reflector loses track of the side being drawn
    (from) => from === camera && picture % level.reflectionEvery === 0,
    () => grass.thin(level.reflectionGrass),
    () => grass.thin(...level.grass),
  );

  let lastTime = 0;
  let finale = createFinale({ palette: config.palette, settings: config.finale, pathLength: path.length });
  scene.add(finale.group, finale.arcades);


  // the silver ball's reflections: a small snapshot of the scene around it,
  // refreshed every few frames while the finale shows (config.finale.orb.reflect):
  // all six sides at first, then one at a time, so no single frame takes long
  const orbProbe = new THREE.WebGLCubeRenderTarget(256, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const orbCamera = new THREE.CubeCamera(0.1, 600, orbProbe);
  let orbFrame = 0;
  const useProbe = (f) => {
    if (f.orb) f.orb.material.envMap = orbProbe.texture;
  };
  useProbe(finale);
  const reflectOrb = () => {
    const orb = finale.orb;
    if (!orb || !finale.group.visible) return;
    const every = Math.max(1, Math.round((config.finale.orb.reflect ?? 30) / 6));
    const n = orbFrame++;
    if (n % every !== 0) return;
    orb.visible = false;
    orb.getWorldPosition(orbCamera.position);
    if (n === 0) orbCamera.update(renderer, scene);
    else {
      orbCamera.updateMatrixWorld();
      const side = (n / every) % 6;
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(orbProbe, side);
      renderer.render(scene, orbCamera.children[side]);
      renderer.setRenderTarget(before);
    }
    orb.visible = true;
  };

  // the origami cat on the steps (config.finale.cat): loads in the background,
  // stands on its platform so it rises out of the water with it
  let cat = null;
  const seatCat = () => {
    if (!cat) return;
    const C = config.finale.cat;
    const tiers = finale.tiers;
    const k = Math.min(tiers.length - 1, Math.max(0, Math.round(C.tier)));
    const tier = tiers[k];
    const inner = tiers[k + 1] ? tiers[k + 1].radius : 0;
    // the middle of the step's tread; on the top platform, part way out from the centre
    const R = tiers[k + 1] ? (tier.radius + inner) / 2 : tier.radius * 0.6;
    const a = THREE.MathUtils.degToRad(C.angle);
    cat.fit(C);
    tier.mesh.add(cat.object);
    cat.object.position.set(R * Math.sin(a), (tier.top - tier.bottom) / 2, R * Math.cos(a));
    // the model looks along +z, towards the camera; facing turns it from there
    cat.object.rotation.y = THREE.MathUtils.degToRad(C.facing ?? 0);
  };
  loadCat(`${import.meta.env.BASE_URL.replace(/\/+$/, '')}/models/origami-cat.fbx`, {
    color: config.palette.wall,
    settings: config.finale.cat,
  })
    .then((c) => {
      cat = c;
      seatCat();
    })
    .catch((e) => console.warn("origami cat:", e)); // no cat, the scene carries on
  // the way out (config.finale.exit): the portal pass draws it, from exit()
  const exitPos = new THREE.Vector3();
  const exitEye = new THREE.Vector3();
  const exitShape = { x: 0.5, y: 0.5, r: 0, floor: 0, edge: 1 };
  // ...and the soft shadow at its foot
  const doorShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 }, uHalf: { value: new THREE.Vector2() } },
      vertexShader: `uniform vec2 uHalf; varying vec2 vP; void main() { vP = position.xz * (uHalf * 2.0 + 5.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uK; uniform vec2 uHalf; varying vec2 vP;
        void main() {
          float d = length(max(abs(vP) - uHalf, 0.0));
          float a = (0.45 * exp(-d * 5.0) + 0.55 * exp(-d * 1.3)) * (1.0 - smoothstep(1.6, 2.5, d));
          gl_FragColor = vec4(0.2, 0.3, 0.52, a * uK);
        }`,
      transparent: true,
      depthWrite: false,
    }),
  );
  doorShadow.visible = false;
  scene.add(doorShadow);
  const petals = createPetals({ settings: config.petals, fog: config.fog, palette: config.palette });
  scene.add(petals.mesh);
  await nextFrame();

  // tone mapping, then the lens pass; the result stays in a texture for the portal to show
  const post = createPost(renderer, scene, camera, config.post);
  post.setSize(width, height, dpr);

  const state = {
    travel: 0,
    turn: 0, // how far to the side it looks, following the bends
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
    const hit = pickSurface(raycaster.ray, openZ, config.terrain);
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
    setQuality(to) {
      level = to;
      const [near, far] = level.grass;
      grass.thin(near, far);
      grass.widen(Math.pow(near, -0.3), Math.pow(far, -0.4));
      water.setScale(level.reflection);
      post.setQuality(level);
    },
    setSize(w, h, ratio) {
      dpr = ratio;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      post.setSize(w, h, dpr);
      height = h;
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

      // the camera follows the river's course, taking its bends softly, gently bobbing,
      // and lifts a little at the end so you look down onto the stairs
      const z = path.startZ - state.travel;
      const lift = smoothstep(path.length - 70, path.length, state.travel) * path.endLift;
      const middle = (at) => riverX(at, config.terrain.river);
      const { cut, turn, ease } = path.bends;
      const along = (at) => easedRiverX(at, config.terrain.river, cut);
      const x = along(z);
      // it only starts to turn once the mission statement is behind it
      const bend = (along(z - path.lookAhead) - x) * turn * smoothstep(path.startZ - 32, path.startZ - 62, z);
      state.turn = damp(state.turn, bend, ease, dt);
      camera.position.set(
        x + state.pointerSmooth.x * 0.6,
        path.height + lift + Math.sin(time * 0.6) * 0.04 + state.pointerSmooth.y * 0.2,
        z,
      );
      // (portal-world.ts keeps the mission statement on this sightline: LOOK_RISE)
      look.set(x + state.turn + state.pointerSmooth.x * 5, path.height + 0.9 + lift * 0.6 + (lift / path.endLift) * path.endLook + state.pointerSmooth.y * 2, z - path.lookAhead);
      camera.lookAt(look);

      sky.update(time, camera);
      petals.update(time, camera);
      trail.update(camera, dt, middle(z - config.trail.ahead));
      grassPush.update(camera, dt, middle(z - config.grassPush.ahead));
      lastTime = time;
      finale.update(state.travel, time);
      cat?.update(time);
      reflectOrb();
      water.update(time, trail, finale.water);
      grass.update(time, camera.position.z, grassPush);
    },
    render(time) {
      picture++;
      post.render(time);
    },
    output() {
      return post.texture;
    },
    /**
     * The way out (the glass door, config.finale.exit), turned by `spin`
     * radians (time: for its hovering). Returns where it stands on
     * screen: { x, y } its middle (0..1 across the screen, from the bottom
     * left), r half its height (of the screen height), and floor and edge:
     * the height of the step it stands on and the distance to that step's
     * front edge, from the camera, in units of its own distance. Call after
     * update(). Returns null while it is under water.
     */
    exit(spin, time) {
      const E = config.finale.exit;
      const top = finale.tiers[finale.tiers.length - 1];
      const rise = smoothstep(path.length - E.rise[0], path.length - E.rise[1], state.travel);
      doorShadow.visible = rise > 0.02;
      if (rise <= 0) return null;
      const step = finale.group.position.y + top.mesh.position.y + (top.top - top.bottom) / 2;
      const floor = Math.max(0, step); // the water's surface, until the step is out
      camera.updateMatrixWorld();
      exitPos.set(top.circle[0], step + E.float + Math.sin(time * 0.8) * E.bob + E.height / 2 - (1 - rise) * (E.height + E.float + 1), top.circle[1]);
      const far = -exitEye.copy(exitPos).applyMatrix4(camera.matrixWorldInverse).z;
      exitPos.project(camera);
      exitShape.x = exitPos.x * 0.5 + 0.5;
      exitShape.y = exitPos.y * 0.5 + 0.5;
      exitShape.r = E.height / 2 / far / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      exitShape.floor = (floor - camera.position.y) / far;
      exitShape.edge = (camera.position.z - top.circle[1] - top.radius) / far;
      const { uHalf } = doorShadow.material.uniforms;
      uHalf.value.set(E.width, E.thick).multiplyScalar(E.height / 2);
      doorShadow.scale.set(uHalf.value.x * 2 + 5, 1, uHalf.value.y * 2 + 5);
      doorShadow.rotation.y = spin;
      doorShadow.position.set(top.circle[0], step + 0.03, top.circle[1]);
      doorShadow.material.uniforms.uK.value = E.shadow * rise;
      return exitShape;
    },
    /** the world all round the end scene, as a cube texture (the silver ball's snapshot) */
    around() {
      return orbProbe.texture;
    },
    /** Rebuild the platforms and arches from config.finale (used by the dev slider panel). */
    rebuildFinale() {
      cat?.object.removeFromParent(); // keep the cat: it is seated again below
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
      useProbe(finale);
      orbFrame = 0;
      scene.add(finale.group, finale.arcades);
      seatCat();
      finale.update(state.travel, lastTime);
    },
  };
}
