import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/* The cat on the steps (public/models/cat.bin)                        */
/* ------------------------------------------------------------------ */
/*
 * A smooth dark grey cat with orange eyes, sculpted by scripts/build-cat.mjs. It has no skeleton;
 * it comes alive in the vertex shader. Every point carries how much it goes
 * with the tail (0 at its root … 1 at its tip) and with the head:
 *  - the tail sways slowly, its tip a little behind its root;
 *  - the head nods and turns a touch, now and then;
 *  - the whole cat breathes and shifts its weight, very slightly.
 *
 * Model space: y up, standing on y = 0, head towards +z.
 */
const MODEL = {
  height: 38, // to the tips of its ears
  tail: [0, 21.3, -18], // where the tail starts
  head: [0, 23.5, 13.5], // the head's turning point
};

/** cat.bin: counts, positions (1/512), normals, colours, movement, triangles */
function read(buffer) {
  const [points, corners] = new Uint32Array(buffer, 0, 2);
  const geometry = new THREE.BufferGeometry();
  let at = 8;
  const take = (Type, name, normalized) => {
    const data = new Type(buffer, at, points * 4);
    at += data.byteLength;
    geometry.setAttribute(name, new THREE.BufferAttribute(data, 4, normalized));
  };
  take(Int16Array, 'position', false);
  take(Int8Array, 'normal', true);
  take(Uint8Array, 'aTint', true);
  take(Uint8Array, 'aMove', true);
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(buffer, at, corners), 1));
  return geometry;
}

/** Loads the cat. Returns { object, fit(settings), update(time) }. */
export async function loadCat(url, { color, settings }) {
  const file = await fetch(url);
  if (!file.ok) throw new Error(`cat: ${file.status}`);
  const geometry = read(await file.arrayBuffer());
  const uniforms = {
    uTime: { value: 0 },
    uTail: { value: settings.tail },
    uHead: { value: settings.head },
    uBody: { value: settings.body ?? 1 },
  };
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0 });
  const v3 = (a) => `vec3(${a.map((n) => n.toFixed(2)).join(', ')})`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aTint;
        attribute vec4 aMove;
        uniform float uTime;
        uniform float uTail;
        uniform float uHead;
        uniform float uBody;
        varying vec3 vTint;
        varying vec3 vCoat;
        varying float vOwn;
        // turn a point about c, and its normal with it
        void turnX(inout vec3 p, inout vec3 n, vec3 c, float a) {
          mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
          p.yz = c.yz + m * (p.yz - c.yz);
          n.yz = m * n.yz;
        }
        void turnY(inout vec3 p, inout vec3 n, vec3 c, float a) {
          mat2 m = mat2(cos(a), -sin(a), sin(a), cos(a));
          p.xz = c.xz + m * (p.xz - c.xz);
          n.xz = m * n.xz;
        }
        void turnZ(inout vec3 p, inout vec3 n, vec3 c, float a) {
          mat2 m = mat2(cos(a), sin(a), -sin(a), cos(a));
          p.xy = c.xy + m * (p.xy - c.xy);
          n.xy = m * n.xy;
        }
        void alive(inout vec3 p, inout vec3 n) {
          float tw = aMove.x;
          if (tw > 0.0) {
            // the tip follows the root a moment later
            float late = uTime - tw * 1.1;
            float sway = sin(late * 0.9) * 0.26 + sin(late * 0.37 + 1.3) * 0.12;
            turnZ(p, n, ${v3(MODEL.tail)}, sway * uTail * tw);
            turnY(p, n, ${v3(MODEL.tail)}, sway * 0.6 * uTail * tw);
            turnX(p, n, ${v3(MODEL.tail)}, sin(late * 0.6) * 0.06 * uTail * tw);
          }
          // a slow look around and a small nod
          float look = (sin(uTime * 0.31) * 0.7 + sin(uTime * 0.83 + 2.0) * 0.3) * 0.22;
          turnY(p, n, ${v3(MODEL.head)}, look * uHead * aMove.y);
          turnX(p, n, ${v3(MODEL.head)}, sin(uTime * 0.47 + 0.6) * 0.05 * uHead * aMove.y);
          // breathing: the chest rises and falls a touch
          p.y *= 1.0 + sin(uTime * 1.5) * 0.01 * smoothstep(0.0, 20.0, p.y);
          // weight shifting from paw to paw, the feet staying put
          float up = smoothstep(0.0, 14.0, p.y);
          p.x += (sin(uTime * 0.55) * 0.6 + sin(uTime * 1.3 + 0.8) * 0.25) * 0.55 * up * uBody;
          p.z += sin(uTime * 0.42 + 2.1) * 0.45 * up * uBody;
        }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        vec3 catAt = position / 512.0;
        alive(catAt, objectNormal);
        vTint = aTint.rgb;
        vOwn = aMove.z; // eyes and nose: their own colour, not the coat's
        vCoat = position / 512.0; // before it moves, so the fur stays on it`,
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = catAt;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTint;
        varying vec3 vCoat;
        varying float vOwn;
        float furHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        float furNoise(vec3 p) {
          vec3 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          vec2 o = vec2(0.0, 1.0);
          return mix(
            mix(mix(furHash(i), furHash(i + o.yxx), f.x), mix(furHash(i + o.xyx), furHash(i + o.yyx), f.x), f.y),
            mix(mix(furHash(i + o.xxy), furHash(i + o.yxy), f.x), mix(furHash(i + o.xyy), furHash(i + 1.0), f.x), f.y), f.z);
        }`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // folds and undersides fall into a cool, soft shade
        float shade = max(vTint.r, max(vTint.g, vTint.b));
        // the coat: fine hairs lying backwards and down, in soft tufts
        vec3 hair = vec3(vCoat.x, vCoat.y + vCoat.z * 0.35, vCoat.z - vCoat.y * 0.35) * vec3(4.2, 3.4, 1.0);
        float fur = furNoise(hair) * 0.6 + furNoise(hair * 0.36 + 9.0) * 0.4 - 0.5;
        diffuseColor.rgb *= 1.0 + fur * 0.5;
        diffuseColor.rgb *= vTint * mix(vec3(0.8, 0.84, 1.0), vec3(1.0), smoothstep(0.55, 1.0, shade));
        diffuseColor.rgb = mix(diffuseColor.rgb, vTint, vOwn);`,
      )
      // the eyes are wet, the coat is not
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.15, vOwn);')
      // light caught in the hairs along its outline
      .replace('#include <opaque_fragment>', 'outgoingLight += vec3(1.0, 0.97, 0.98) * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0) * 0.1 * (1.0 - vOwn);\n#include <opaque_fragment>');
  };

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; // the shader moves and scales the points
  const object = new THREE.Group();
  object.add(mesh);
  object.name = 'cat';

  return {
    object,
    /** Fit the cat to its settings (size and movement). */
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
