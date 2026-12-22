import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

/* ------------------------------------------------------------------ */
/* The origami cat on the steps (public/models/origami-cat.fbx)        */
/* ------------------------------------------------------------------ */
/*
 * The model has no skeleton, so it comes alive in the vertex shader:
 *  - the tail (the thin end behind the body) sways slowly from side to
 *    side, more towards its tip, and lifts a little;
 *  - the head nods and turns a touch, now and then;
 *  - the whole cat breathes, very slightly.
 * Folded-paper look: flat shading, so every facet catches the light (the
 * facets follow the motion by themselves).
 *
 * Model space (after baking the file's own transforms): y up, standing on
 * y = 0, head towards +z, about 35 units tall and 62 long.
 */
const MODEL = {
  height: 35.3,
  tail: { from: -20.5, to: -32, pivot: [0, 10, -20.5] }, // where the tail starts and ends (z), and its root
  head: { pivot: [0, 22, 15], z: [13, 19], y: [15, 21] }, // the head's turning point and how it blends into the body
};

/** Loads the cat. Returns { object, update(time) }. */
export async function loadCat(url, { color, settings }) {
  const file = await new FBXLoader().loadAsync(url);
  file.updateMatrixWorld(true);
  let source = null;
  file.traverse((o) => {
    if (o.isMesh && o.name === 'ORIGAMI_Chat') source = o;
  });
  if (!source) throw new Error('origami cat: mesh not found');

  const geometry = source.geometry.clone().applyMatrix4(source.matrixWorld);
  geometry.deleteAttribute('normal'); // flat shading works them out per facet
  const uniforms = {
    uTime: { value: 0 },
    uTail: { value: settings.tail },
    uHead: { value: settings.head },
    uBody: { value: settings.body ?? 1 },
  };
  const material = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.75,
    metalness: 0,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const T = MODEL.tail;
  const H = MODEL.head;
  const v3 = (a) => `vec3(${a.map((n) => n.toFixed(2)).join(', ')})`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uTail;
        uniform float uHead;
        uniform float uBody;
        vec3 turnY(vec3 p, vec3 c, float a) {
          vec3 d = p - c;
          float s = sin(a), k = cos(a);
          return c + vec3(d.x * k + d.z * s, d.y, -d.x * s + d.z * k);
        }
        vec3 turnX(vec3 p, vec3 c, float a) {
          vec3 d = p - c;
          float s = sin(a), k = cos(a);
          return c + vec3(d.x, d.y * k - d.z * s, d.y * s + d.z * k);
        }`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // tail: bends more towards the tip, swaying slowly, lifting a little
        float tw = 1.0 - smoothstep(${T.to.toFixed(2)}, ${T.from.toFixed(2)}, transformed.z);
        if (tw > 0.0) {
          float sway = sin(uTime * 0.9) * 0.55 + sin(uTime * 0.37 + 1.3) * 0.25;
          transformed = turnY(transformed, ${v3(T.pivot)}, sway * uTail * tw);
          transformed = turnX(transformed, ${v3(T.pivot)}, (0.12 + sin(uTime * 0.6) * 0.08) * uTail * tw);
        }
        // head: a slow look around and a small nod
        float hw = smoothstep(${H.z[0].toFixed(1)}, ${H.z[1].toFixed(1)}, transformed.z) * smoothstep(${H.y[0].toFixed(1)}, ${H.y[1].toFixed(1)}, transformed.y);
        if (hw > 0.0) {
          float look = (sin(uTime * 0.31) * 0.7 + sin(uTime * 0.83 + 2.0) * 0.3) * 0.22;
          float nod = sin(uTime * 0.47 + 0.6) * 0.07;
          transformed = turnY(transformed, ${v3(H.pivot)}, look * uHead * hw);
          transformed = turnX(transformed, ${v3(H.pivot)}, nod * uHead * hw);
        }
        // breathing: the chest rises and falls a touch
        transformed.y *= 1.0 + sin(uTime * 1.5) * 0.012 * smoothstep(0.0, 20.0, transformed.y);
        // weight shifting from paw to paw: the body leans a little side to side
        // and rocks forward and back, the feet stay put
        float up = smoothstep(0.0, 14.0, transformed.y);
        transformed.x += (sin(uTime * 0.55) * 0.6 + sin(uTime * 1.3 + 0.8) * 0.25) * 0.55 * up * uBody;
        transformed.z += sin(uTime * 0.42 + 2.1) * 0.45 * up * uBody;`,
      );
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // the shader moves vertices past the bounds
  const object = new THREE.Group();
  object.add(mesh);
  object.name = 'origami-cat';

  return {
    object,
    /** Fit the cat to its settings (size and facing). */
    fit(s) {
      mesh.scale.setScalar(s.size / MODEL.height);
      uniforms.uTail.value = s.tail;
      uniforms.uHead.value = s.head;
      uniforms.uBody.value = s.body ?? 1;
    },
    update(time) {
      uniforms.uTime.value = time;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
