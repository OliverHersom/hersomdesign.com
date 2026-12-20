import * as THREE from 'three';
import { seeded } from '../utils/math.js';

/**
 * Blossom petals drifting on the breeze, top-left → bottom-right.
 * Instanced quads animated entirely on the GPU: each petal drifts, sways and
 * tumbles, and wraps around a box that travels with the camera, so there are
 * always petals in view without spawning or removing anything.
 */
const vertexShader = /* glsl */ `
attribute vec4 aSeed;   // xyz = start position in the box (0..1), w = phase
attribute vec3 aAxis;   // tumble axis
attribute float aSize;

uniform float uTime;
uniform vec3  uCam;
uniform vec3  uArea;
uniform vec3  uDrift;
uniform float uSway;
uniform float uSpin;

varying vec2  vUv;
varying float vFade;
varying float vShade;
varying float vDist;

// rotate v around unit axis a by angle t
vec3 rotate(vec3 v, vec3 a, float t) {
  float c = cos(t), s = sin(t);
  return v * c + cross(a, v) * s + a * dot(a, v) * (1.0 - c);
}

void main() {
  float phase = aSeed.w * 6.2831;
  float speed = 0.75 + aSeed.w * 0.5;
  float t = uTime;

  // box anchored to the camera: a little behind it, mostly ahead, from just above the water
  vec3 boxMin = vec3(uCam.x - uArea.x * 0.5, 0.15, uCam.z - uArea.z + 4.0);
  vec3 start = aSeed.xyz * uArea;
  vec3 drift = uDrift * t * speed;
  vec3 sway = vec3(sin(t * 1.1 + phase), sin(t * 1.7 + phase * 1.3) * 0.4, cos(t * 0.9 + phase)) * uSway;
  vec3 local = mod(start + drift + sway - (boxMin - vec3(0.0)), uArea);
  vec3 centre = boxMin + local;

  // fade in/out at the box faces so wrapping is invisible
  vec3 e = local / uArea;
  vec3 f = smoothstep(0.0, 0.08, e) * smoothstep(1.0, 0.92, e);
  vFade = f.x * f.y * f.z * smoothstep(0.15, 0.6, centre.y);

  // tumbling petal
  vec3 corner = vec3(position.xy * aSize, 0.0);
  float angle = t * uSpin * (0.6 + aSeed.w) + phase;
  corner = rotate(corner, aAxis, angle);
  // which side faces the light, for a gentle shading flicker as it turns
  vShade = abs(rotate(vec3(0.0, 0.0, 1.0), aAxis, angle).y);

  vec3 world = centre + corner;
  vUv = uv;
  vDist = length(world - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3  uColorA;
uniform vec3  uColorB;
uniform float uOpacity;
uniform vec3  uFogColor;
uniform float uFogNear;
uniform float uFogFar;

varying vec2  vUv;
varying float vFade;
varying float vShade;
varying float vDist;

void main() {
  // soft petal: an ellipse with a small notch at the tip
  vec2 p = (vUv - 0.5) * vec2(2.0, 1.4);
  float d = length(p);
  // petals very close to the camera are out of focus: softer and fainter
  float defocus = 1.0 - smoothstep(0.6, 3.0, vDist);
  float soft = 0.25 + defocus * 0.6;
  float a = 1.0 - smoothstep(1.0 - soft, 1.0, d);
  a *= smoothstep(0.0, 0.25, length(vUv - vec2(0.5, 1.02)));   // notch

  vec3 col = mix(uColorB, uColorA, smoothstep(-0.2, 0.9, vUv.y) * 0.6 + vShade * 0.4);
  col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vDist));

  float alpha = a * vFade * uOpacity * (1.0 - defocus * 0.5);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createPetals({ settings, fog, palette }) {
  const quad = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  geo.setAttribute('uv', quad.getAttribute('uv'));

  const n = settings.count;
  const seeds = new Float32Array(n * 4);
  const axes = new Float32Array(n * 3);
  const sizes = new Float32Array(n);
  const rand = seeded(23);
  const axis = new THREE.Vector3();
  const [sMin, sMax] = settings.size;
  for (let i = 0; i < n; i++) {
    seeds.set([rand(), rand(), rand(), rand()], i * 4);
    axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
    axes.set([axis.x, axis.y, axis.z], i * 3);
    sizes[i] = sMin + rand() * (sMax - sMin);
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.setAttribute('aAxis', new THREE.InstancedBufferAttribute(axes, 3));
  geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uArea: { value: new THREE.Vector3(...settings.area) },
      uDrift: { value: settings.drift },
      uSway: { value: settings.sway },
      uSpin: { value: settings.spin },
      uColorA: { value: settings.colorA },
      uColorB: { value: settings.colorB },
      uOpacity: { value: settings.opacity },
      uFogColor: { value: palette.fog },
      uFogNear: { value: fog.near },
      uFogFar: { value: fog.far },
    },
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false; // positions are computed on the GPU
  mesh.renderOrder = 2; // after the opaque scene

  return {
    mesh,
    uniforms: material.uniforms,
    update(time, camera) {
      material.uniforms.uTime.value = time;
      material.uniforms.uCam.value.copy(camera.position);
    },
  };
}
