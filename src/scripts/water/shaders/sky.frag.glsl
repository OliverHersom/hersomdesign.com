// Evening sky: deep blue zenith → lavender → peach horizon, warm sun glow,
// and small drifting clouds projected onto a flat cloud layer (so they
// shrink and bunch up in perspective towards the horizon).

uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uCloudLit;
uniform vec3 uCloudShadow;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uCloudCover;   // 0..1
uniform float uCloudScale;   // larger = smaller clouds

varying vec3 vDir;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    s += a * noise(p);
    p = p * 2.07 + vec2(11.3, 7.1);
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  vec3 sunDir = normalize(uSunDir);
  float y = d.y;
  float sunAmt = max(dot(d, sunDir), 0.0);

  // gradient: horizon warms up towards the sun
  vec3 horizon = mix(uHorizon, uSunColor, pow(sunAmt, 4.0) * 0.2);
  vec3 col = mix(horizon, uMid, smoothstep(0.0, 0.2, y));
  col = mix(col, uTop, smoothstep(0.15, 0.75, y));
  col = mix(col, uHorizon * 0.85, smoothstep(0.0, -0.2, y));

  // sun disc + glow
  col += uSunColor * (pow(sunAmt, 1400.0) * 0.8 + pow(sunAmt, 40.0) * 0.12 + pow(sunAmt, 5.0) * 0.04);

  // clouds on a flat layer
  if (y > 0.0) {
    vec2 cp = d.xz / (y + 0.05) * uCloudScale;
    cp += vec2(uTime * 0.006, uTime * 0.0025);
    float n = fbm(cp);
    float threshold = 1.0 - uCloudCover;
    float c = smoothstep(threshold, threshold + 0.12, n);
    c *= smoothstep(0.01, 0.1, y); // dissolve into horizon haze

    // fake self-shadowing: compare density a step towards the sun
    float nSun = fbm(cp + sunDir.xz * 0.12);
    float lit = clamp(0.55 + (n - nSun) * 5.0, 0.0, 1.0);
    vec3 cloud = mix(uCloudShadow, uCloudLit, lit);
    cloud += uSunColor * pow(sunAmt, 10.0) * 0.6; // silver lining near the sun

    col = mix(col, cloud, c * 0.92);
  }

  gl_FragColor = vec4(col, 1.0);
}
