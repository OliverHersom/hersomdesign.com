import * as THREE from 'three';
import { terrainUniforms } from './heightmap.js';
import terrainGLSL from '../shaders/terrain.glsl?raw';
import heightmapGLSL from '../shaders/heightmap.glsl?raw';
import grassVert from '../shaders/grass.vert.glsl?raw';
import grassFrag from '../shaders/grass.frag.glsl?raw';
import { seeded } from '../utils/math.js';

/** One tapered blade: x in [-0.5, 0.5], y in [0, 1], uv.y = height along the blade. */
function bladeGeometry(segments = 4) {
  const positions = [];
  const uvs = [];
  const indices = [];
  for (let i = 0; i < segments; i++) {
    const y = i / segments;
    const w = 0.5 * Math.pow(1 - y, 0.7); // long, fine taper to a point
    positions.push(-w, y, 0, w, y, 0);
    uvs.push(0, y, 1, y);
  }
  positions.push(0, 1, 0); // tip
  uvs.push(0.5, 1);
  for (let i = 0; i < segments - 1; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const last = (segments - 1) * 2;
  indices.push(last, last + 1, segments * 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Wind-blown grass over both banks, right down to the water. Two fixed sets
 * of blades travel with the camera (see grass.vert.glsl), so the path can be
 * as long as you like: a dense patch of fine blades close by, and a long one
 * of fewer, broader blades out to the fog.
 */
export function createGrass({ palette, sunDirection, fog, wind, terrain, settings, push, heightmap, openZ = -1e5, share = 1 }) {
  // shared by both patches
  const shared = {
    ...terrainUniforms(terrain),
    ...heightmap.uniforms,
    ...heightmap.tufts,
    uOpenZ: { value: openZ },
    uTime: { value: 0 },
    uCamZ: { value: 0 },
    uTufts: { value: settings.tufts },
    uWindDir: { value: wind.direction },
    uWindStrength: { value: settings.windStrength },
    uBase: { value: palette.grassBase },
    uTip: { value: palette.grassTip },
    uWindColor: { value: palette.grassWind },
    uWindWaves: { value: settings.windWaves },
    uSoftness: { value: settings.softness },
    uNearSoftness: { value: settings.nearSoftness },
    uPush: { value: null },
    uPushCenter: { value: new THREE.Vector2() },
    uPushSize: { value: push.size },
    uPushStrength: { value: push.strength },
    uSunColor: { value: palette.sun },
    uSunDir: { value: sunDirection },
    uFogColor: { value: palette.fog },
    uFogNear: { value: fog.near },
    uFogFar: { value: fog.far },
  };

  const patch = ({ count, length, behind, spread, segments, broad }, seed) => {
    const blade = bladeGeometry(segments);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = blade.index;
    geo.setAttribute('position', blade.getAttribute('position'));
    geo.setAttribute('uv', blade.getAttribute('uv'));

    const n = Math.round(count * share);
    const offsets = new Float32Array(n * 3);
    const scales = new Float32Array(n * 2);
    const rands = new Float32Array(n);
    const rand = seeded(seed);
    const [hMin, hMax] = settings.height;
    const [wMin, wMax] = settings.width;
    for (let i = 0; i < n; i++) {
      const side = rand() < 0.5 ? -1 : 1;
      // from the river's middle; denser near the water, thinning out up the hills
      offsets[i * 3] = side * (terrain.channel - 4 + Math.pow(rand(), 1.5) * spread);
      offsets[i * 3 + 1] = rand() * length;
      offsets[i * 3 + 2] = rand() * Math.PI * 2;
      // width follows height: short blades are also thin, so nothing reads as a stubby spike
      const t = rand();
      scales[i * 2] = hMin + t * (hMax - hMin);
      scales[i * 2 + 1] = (wMin + t * (wMax - wMin)) * (0.75 + rand() * 0.25) * broad;
      rands[i] = rand();
    }
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 2));
    geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rands, 1));
    geo.instanceCount = n;

    const material = new THREE.ShaderMaterial({
      vertexShader: terrainGLSL + '\n' + heightmapGLSL + '\n' + grassVert,
      fragmentShader: grassFrag,
      side: THREE.DoubleSide,
      uniforms: { ...shared, uPatchLength: { value: length }, uBehind: { value: behind }, uBroad: { value: 1 } },
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false; // positions are computed on the GPU
    return { mesh, n };
  };

  const patches = [patch(settings.near, 7), patch(settings.far, 11)];
  const group = new THREE.Group();
  group.add(...patches.map((p) => p.mesh));

  return {
    mesh: group,
    uniforms: shared,
    /** draw only this share of the blades (1 = all), close by and far */
    thin(near, far = near) {
      [near, far].forEach((k, i) => (patches[i].mesh.geometry.instanceCount = Math.round(patches[i].n * k)));
    },
    /** how much wider the blades are, to make up for fewer of them: hardly
     *  close by, where each one shows */
    widen(near, far) {
      [near, far].forEach((k, i) => (patches[i].mesh.material.uniforms.uBroad.value = k));
    },
    update(time, cameraZ, pushSim) {
      shared.uTime.value = time;
      shared.uCamZ.value = cameraZ;
      shared.uPush.value = pushSim.texture;
      shared.uPushCenter.value.copy(pushSim.center);
    },
  };
}
