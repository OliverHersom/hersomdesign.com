uniform vec3  uBase;
uniform vec3  uTip;
uniform vec3  uWindColor;
uniform float uWindWaves;
uniform float uSoftness;
uniform float uNearSoftness;
uniform vec3  uSunColor;
uniform vec3  uSunDir;
uniform vec3  uFogColor;
uniform float uFogNear;
uniform float uFogFar;

varying float vH;
varying float vWave;
varying float vPush;
varying float vRand;
varying float vTuft;
varying vec3  vWorld;

void main() {
  float dist = length(cameraPosition - vWorld);
  vec3 field = mix(uBase, uTip, 0.55);

  // up close, a dark base against a light tip on every blade reads as stripes:
  // flatten the base-to-tip gradient and the per-blade variation near the camera
  float near = (1.0 - smoothstep(2.0, 25.0, dist)) * uNearSoftness;
  float grad = mix(smoothstep(0.0, 1.0, vH), 0.35 + 0.45 * vH, near);
  vec3 col = mix(uBase, uTip, grad);
  col *= 1.0 + (vRand - 0.5) * 0.14 * (1.0 - near);
  col = mix(col, uBase, (1.0 - smoothstep(0.25, 0.65, vTuft)) * 0.4 * (1.0 - vH * 0.5)); // the hollows between tufts

  // with distance, blades melt into one soft field colour instead of fine noisy stripes
  float far = smoothstep(4.0, 40.0, dist) * uSoftness;
  col = mix(col, field, max(far * 0.8, near * 0.45));

  // wind waves: bent blades show their lighter sides, so the bands read as a sheen
  float sheen = (vWave * uWindWaves + vPush * 0.7) * smoothstep(0.1, 0.9, vH);
  col = mix(col, uWindColor, clamp(sheen, 0.0, 0.85));

  // back-lit translucency when looking towards the sun
  vec3 V = normalize(cameraPosition - vWorld);
  float back = pow(max(dot(-V, normalize(uSunDir)), 0.0), 5.0);
  col += uSunColor * back * vH * 0.3;

  col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, dist));

  gl_FragColor = vec4(col, 1.0);
}
