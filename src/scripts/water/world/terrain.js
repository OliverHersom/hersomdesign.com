import * as THREE from 'three';
import terrainGLSL from '../shaders/terrain.glsl?raw';
import { terrainUniforms } from './heightmap.js';
import heightmapGLSL from '../shaders/heightmap.glsl?raw';

/**
 * Rolling hills on both sides of the water channel.
 * A flat grid displaced on the GPU by terrainHeight() (shaders/terrain.glsl),
 * using a patched MeshStandardMaterial so it still gets three's lighting + fog.
 */
export function createTerrain({ palette, settings, heightmap, openZ = -1e5 }) {
  const length = settings.zStart - settings.zEnd;
  const geo = new THREE.PlaneGeometry(
    settings.width,
    length,
    Math.round(settings.width * settings.segmentsPerUnit),
    Math.round(length * settings.segmentsPerUnit),
  );
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, (settings.zStart + settings.zEnd) / 2);

  const uniforms = {
    ...terrainUniforms(settings),
    uOpenZ: { value: openZ },
    uLow: { value: palette.terrainLow },
    uHigh: { value: palette.terrainHigh },
    ...heightmap.uniforms,
  };

  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${terrainGLSL}
        ${heightmapGLSL}
        varying float vTH;
        varying float vVar;
        varying vec2 vXZ;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float e = 0.6;
        float hL = sampleHeight(position.xz - vec2(e, 0.0));
        float hR = sampleHeight(position.xz + vec2(e, 0.0));
        float hD = sampleHeight(position.xz - vec2(0.0, e));
        float hU = sampleHeight(position.xz + vec2(0.0, e));
        vec3 objectNormal = normalize(vec3(hL - hR, 2.0 * e, hD - hU));`,
      )
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed = vec3(position.x, sampleHeight(position.xz), position.z);
        vTH = transformed.y;
        vXZ = position.xz;
        vVar = tNoise(position.xz * 0.12) * 0.6 + tNoise(position.xz * 0.6) * 0.4;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uLow;
        uniform vec3 uHigh;
        varying float vTH;
        varying float vVar;
        varying vec2 vXZ;
        float gHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 9137.31); }
        float gNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(gHash(i), gHash(i + vec2(1, 0)), f.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 land = mix(uLow, uHigh, smoothstep(0.0, 18.0, vTH) * 0.6 + vVar * 0.4);
        // tufts, so the hills beyond the last blades still read as grass
        land *= 0.74 + 0.5 * (gNoise(vXZ * 1.1) * 0.6 + gNoise(vXZ * 3.7) * 0.4);
        // darker where the roots meet the water
        diffuseColor.rgb = land * mix(0.8, 1.0, smoothstep(0.0, 0.7, vTH));`,
      );
  };

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false; // bounds are flat before GPU displacement
  return { mesh, uniforms };
}
