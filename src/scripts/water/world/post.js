import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import vertexShader from '../shaders/post.vert.glsl?raw';
import fragmentShader from '../shaders/post.frag.glsl?raw';

/**
 * Render → tone map / sRGB (OutputPass) → lens pass (aberration, vignette, grain).
 * The lens pass runs last so grain and fringing are applied in display space.
 */
export function createPost(renderer, scene, camera, settings) {
  // Multisampled target: without it the composer renders the scene with no
  // anti-aliasing, and thin grass blades turn into jagged, flickering lines
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: settings.msaa ?? 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new OutputPass());

  const lens = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uAberration: { value: settings.aberration },
      uAberrationCentre: { value: settings.aberrationCentre ?? 0.15 },
      uEdgeBlur: { value: settings.edgeBlur },
      uEdgeStart: { value: settings.edgeStart },
      uGrain: { value: settings.grain },
      uVignette: { value: settings.vignette },
      uSaturation: { value: settings.saturation ?? 1 },
      uDepth: { value: settings.depth ?? 1 },
      uResolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader,
    fragmentShader,
  });
  composer.addPass(lens);

  return {
    composer,
    lens,
    setSize(w, h, dpr) {
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      lens.uniforms.uResolution.value.set(w * dpr, h * dpr);
    },
    render(time) {
      lens.uniforms.uTime.value = time;
      composer.render();
    },
  };
}
