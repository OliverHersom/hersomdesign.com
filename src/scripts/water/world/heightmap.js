import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import terrainGLSL from '../shaders/terrain.glsl?raw';
import vertexShader from '../shaders/post.vert.glsl?raw';

/** the land's shape (config.terrain), for any material that includes terrain.glsl */
export const terrainUniforms = ({ channel, wobble, hillHeight, river, basin }) => ({
  uChannel: { value: channel },
  uWobble: { value: wobble },
  uHillHeight: { value: hillHeight },
  uRiver: { value: new THREE.Vector4(river.sway, river.bend, river.from, river.to) },
  uBasin: { value: new THREE.Vector3(basin.width, basin.from, basin.to) },
});

/**
 * Bakes terrainHeight() (shaders/terrain.glsl) into a texture once at startup.
 * Terrain and grass then read heights with a single texture fetch per vertex
 * instead of evaluating 5 octaves of noise (several times, for normals) every frame.
 * Its second channel holds the waviness of the grass's wind bands. A second,
 * finer texture holds the grass's tufts (TUFTS): their height and their lean.
 */
const TUFTS = { size: 160, resolution: 1024 }; // world units it covers, then it repeats
export function bakeHeightmap(renderer, { terrain, openZ, resolution = [512, 1024] }) {
  const [resX, resZ] = resolution;
  const min = new THREE.Vector2(-terrain.width / 2, terrain.zEnd);
  const size = new THREE.Vector2(terrain.width, terrain.zStart - terrain.zEnd);

  const target = new THREE.WebGLRenderTarget(resX, resZ, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: `${terrainGLSL}
      uniform vec2 uMin;
      uniform vec2 uSize;
      varying vec2 vUv;
      void main() {
        vec2 p = uMin + vUv * uSize;
        gl_FragColor = vec4(terrainHeight(p), tNoise(p * 0.025 + 3.0), 0.0, 1.0);
      }`,
    uniforms: {
      ...terrainUniforms(terrain),
      uOpenZ: { value: openZ },
      uMin: { value: min },
      uSize: { value: size },
    },
  });

  const tufts = new THREE.WebGLRenderTarget(TUFTS.resolution, TUFTS.resolution, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    depthBuffer: false,
  });
  const tuftMaterial = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader: `${terrainGLSL}
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * ${TUFTS.size.toFixed(1)};
        gl_FragColor = vec4(tNoise(p * 0.9) * 0.6 + tNoise(p * 2.3) * 0.4, tNoise(p * 0.7 + 40.0), 0.0, 1.0);
      }`,
    uniforms: { ...terrainUniforms(terrain), uOpenZ: { value: openZ } },
  });

  const quad = new FullScreenQuad(material);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  quad.render(renderer);
  quad.material = tuftMaterial;
  renderer.setRenderTarget(tufts);
  quad.render(renderer);
  renderer.setRenderTarget(prev);
  quad.dispose();
  material.dispose();
  tuftMaterial.dispose();

  return {
    texture: target.texture,
    min,
    size,
    /** Uniforms to merge into any material that includes heightmap.glsl */
    /** the grass's tufts, for grass.vert.glsl */
    tufts: { uTuftMap: { value: tufts.texture }, uTuftSize: { value: TUFTS.size } },
    uniforms: {
      uHeightMap: { value: target.texture },
      uHeightMin: { value: min },
      uHeightSize: { value: size },
    },
  };
}
