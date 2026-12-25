// Final screen pass (runs after tone mapping / sRGB output):
// lens-style edge blur + radial chromatic aberration that both grow towards
// the edges of the screen, then a light vignette and film grain.
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uAberration;
uniform float uAberrationCentre;
uniform float uEdgeBlur;
uniform float uEdgeStart;
uniform float uGrain;
uniform float uVignette;
uniform float uSaturation;
uniform float uDepth;
uniform vec2  uResolution;

varying vec2 vUv;

uniform int uTaps; // samples of the edge blur, 8 at most

float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 c = vUv - 0.5;
  float r = length(c);                                  // 0 centre → ~0.707 corner
  float edge = smoothstep(uEdgeStart, 0.72, r);         // 0 in the clean centre, 1 at the edges
  edge *= edge;

  // radial colour split, stronger towards the edges
  vec2 ca = c * uAberration * (uAberrationCentre + edge);

  // golden-angle disc blur; radius grows with `edge`. Aspect-corrected so it stays round.
  vec2 aspect = vec2(uResolution.y / uResolution.x, 1.0);
  // blur at least as wide as the colour split, so thin detail (grass blades) gets soft
  // colour fringes instead of three sharp red/green/blue copies (rainbow stripes)
  float radius = max(uEdgeBlur * edge, length(ca / aspect) * 0.5);
  float jitter = rand(vUv * uResolution) * 6.283;       // rotates the pattern per pixel to hide banding

  vec3 col = vec3(0.0);
  if (radius * uResolution.y < 0.5) {
    // sharp centre: no blur needed, just the colour split
    col = vec3(texture2D(tDiffuse, vUv - ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + ca).b);
  } else {
  for (int i = 0; i < 8; i++) {
    if (i >= uTaps) break;
    float fi = float(i);
    float a = fi * 2.39996 + jitter;
    float rr = sqrt((fi + 0.5) / float(uTaps)) * radius;
    vec2 o = vUv + vec2(cos(a), sin(a)) * rr * aspect;
    col.r += texture2D(tDiffuse, o - ca).r;
    col.g += texture2D(tDiffuse, o).g;
    col.b += texture2D(tDiffuse, o + ca).b;
  }
  col /= float(uTaps);
  }

  // the grade: richer colour, deeper light tones
  col = pow(max(col, 0.0), vec3(uDepth));
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(luma), col, uSaturation), 0.0, 1.0);

  float v = smoothstep(0.95, 0.25, length(c * vec2(1.0, 0.85)));
  col *= mix(1.0, v, uVignette);

  float g = rand(floor(vUv * uResolution) + fract(uTime * 13.0) * 100.0);
  col += (g - 0.5) * uGrain;

  gl_FragColor = vec4(col, 1.0);
}
