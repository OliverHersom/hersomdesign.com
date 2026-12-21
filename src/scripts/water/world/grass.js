import * as THREE from 'three';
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
 * Wind-blown grass on both banks. A fixed set of blades travels with the camera
 * (see grass.vert.glsl), so the path can be as long as you like.
 */
export function createGrass({ palette, sunDirection, fog, wind, terrain, settings, push, heightmap, openZ = -1e5 }) {
  const blade = bladeGeometry(4);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = blade.index;
  geo.setAttribute('position', blade.getAttribute('position'));
  geo.setAttribute('uv', blade.getAttribute('uv'));

  const n = settings.count;
  const offsets = new Float32Array(n * 4);
  const scales = new Float32Array(n * 2);
  const rands = new Float32Array(n);
  const rand = seeded(7);
  const [hMin, hMax] = settings.height;
  const [wMin, wMax] = settings.width;

  for (let i = 0; i < n; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    // denser near the water, thinning out up the hills
    const fromShore = Math.pow(rand(), 1.7) * settings.spread;
    offsets[i * 4 + 0] = side * (terrain.channel + (terrain.beach ?? 0) * 0.1 - 3.5 + fromShore);
    offsets[i * 4 + 1] = 0;
    offsets[i * 4 + 2] = rand() * settings.patchLength;
    offsets[i * 4 + 3] = rand() * Math.PI * 2;
    // width follows height: short blades are also thin, so nothing reads as a stubby spike
    const t = rand();
    scales[i * 2 + 0] = hMin + t * (hMax - hMin);
    scales[i * 2 + 1] = (wMin + t * (wMax - wMin)) * (0.75 + rand() * 0.25);
    rands[i] = rand();
  }
  geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 4));
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 2));
  geo.setAttribute('aRand', new THREE.InstancedBufferAttribute(rands, 1));
  geo.instanceCount = n;

  const material = new THREE.ShaderMaterial({
    vertexShader: terrainGLSL + '\n' + heightmapGLSL + '\n' + grassVert,
    fragmentShader: grassFrag,
    side: THREE.DoubleSide,
    uniforms: {
      uChannel: { value: terrain.channel },
      uOpenZ: { value: openZ },
      ...heightmap.uniforms,
      uTime: { value: 0 },
      uCamZ: { value: 0 },
      uPatchLength: { value: settings.patchLength },
      uBehind: { value: settings.behind },
      uWindDir: { value: wind.direction },
      uWindStrength: { value: settings.windStrength },
      uBase: { value: palette.grassBase },
      uTip: { value: palette.grassTip },
      uWindColor: { value: palette.grassWind },
      uWindWaves: { value: settings.windWaves },
      uSoftness: { value: settings.softness },
      uNearSoftness: { value: settings.nearSoftness ?? 0.6 },
      uPush: { value: null },
      uPushCenter: { value: new THREE.Vector2() },
      uPushSize: { value: push.size },
      uPushTexel: { value: 1 / push.resolution },
      uPushStrength: { value: push.strength },
      uSunColor: { value: palette.sun },
      uSunDir: { value: sunDirection },
      uFogColor: { value: palette.fog },
      uFogNear: { value: fog.near },
      uFogFar: { value: fog.far },
    },
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false; // positions are computed on the GPU

  return {
    mesh,
    uniforms: material.uniforms,
    update(time, cameraZ, pushSim) {
      const u = material.uniforms;
      u.uTime.value = time;
      u.uCamZ.value = cameraZ;
      u.uPush.value = pushSim.texture;
      u.uPushCenter.value.copy(pushSim.center);
    },
  };
}
