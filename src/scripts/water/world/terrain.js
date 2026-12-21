import * as THREE from 'three';
import terrainGLSL from '../shaders/terrain.glsl?raw';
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
    uChannel: { value: settings.channel },
    uOpenZ: { value: openZ },
    uLow: { value: palette.terrainLow },
    uHigh: { value: palette.terrainHigh },
    uShore: { value: palette.shore },
    uShoreWet: { value: palette.shoreWet },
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
        varying float vVar;`,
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
        vVar = tNoise(position.xz * 0.12) * 0.6 + tNoise(position.xz * 0.6) * 0.4;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uLow;
        uniform vec3 uHigh;
        uniform vec3 uShore;
        uniform vec3 uShoreWet;
        varying float vTH;
        varying float vVar;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 land = mix(uLow, uHigh, smoothstep(0.0, 18.0, vTH) * 0.7 + vVar * 0.3);
        // the beach: darker wet sand at the water's edge, drying up the slope,
        // with a faint grain; then the land, where the grass starts
        vec3 sand = mix(uShoreWet, uShore, smoothstep(0.0, 0.2, vTH)) * (0.95 + vVar * 0.1);
        diffuseColor.rgb = mix(sand, land, smoothstep(0.34, 0.85, vTH + (vVar - 0.5) * 0.2));`,
      );
  };

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false; // bounds are flat before GPU displacement
  return { mesh, uniforms };
}
