import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import vertexShader from '../shaders/post.vert.glsl?raw';
import fragmentShader from '../shaders/post.frag.glsl?raw';

/**
 * Render → tone map / sRGB (OutputPass) → lens pass (aberration, vignette, grain).
 * The lens pass runs last so grain and fringing are applied in display space.
 */
export function createPost(renderer, scene, camera, settings) {
  // The scene is drawn multisampled: without it thin grass blades turn into
  // jagged, flickering lines. The two passes after it draw no edges, so their
  // targets are plain (an EffectComposer would multisample those too).
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false });
  const flat = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const toned = flat();
  const final = flat();
  const output = new OutputPass();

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
      uTaps: { value: 8 },
      uResolution: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader,
    fragmentShader,
  });

  return {
    lens,
    /** the finished picture */
    texture: final.texture,
    setQuality({ msaa, taps }) {
      lens.uniforms.uTaps.value = taps;
      if (target.samples === msaa) return;
      target.samples = msaa;
      target.dispose(); // made anew with it at the next picture
    },
    setSize(w, h, dpr) {
      for (const t of [target, toned, final]) t.setSize(Math.round(w * dpr), Math.round(h * dpr));
      lens.uniforms.uResolution.value.set(w * dpr, h * dpr);
    },
    render(time) {
      lens.uniforms.uTime.value = time;
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
      output.render(renderer, toned, target);
      lens.render(renderer, final, toned);
      renderer.setRenderTarget(before);
    },
  };
}
