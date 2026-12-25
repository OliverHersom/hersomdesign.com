// One step of a 2D wave-equation height field (the mouse wake).
// R = current height, G = previous height.
// The grid follows the camera, so the previous state is read with a shift.

uniform sampler2D uPrev;
uniform vec2  uTexel;     // 1 / resolution
uniform vec2  uShift;     // how far the grid moved since last step, in grid UV
uniform vec2  uA;         // pointer segment start (grid UV)
uniform vec2  uB;         // pointer segment end   (grid UV)
uniform float uRadius;    // brush radius (grid UV)
uniform float uForce;     // 0 when the pointer did not move this step
uniform float uDamping;

varying vec2 vUv;

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

float inside(vec2 uv) {
  return step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
}

#ifdef LEAN
uniform float uStep;
uniform float uStiffness;
uniform float uDrag;
// The brush through the grass: RG = which way the blades lean and how far,
// BA = how fast that is changing. Each spot is a damped spring; the pointer
// pushes it along its path and out to both sides.
void main() {
  vec2 uv = vUv + uShift;
  vec4 s = texture2D(uPrev, uv) * inside(uv);
  vec2 ab = uB - uA;
  float len = length(ab);
  float h = clamp(dot(vUv - uA, ab) / max(len * len, 1e-8), 0.0, 1.0);
  vec2 away = vUv - (uA + ab * h);
  float d = length(away);
  float press = uForce * exp(-(d * d) / (uRadius * uRadius));
  vec2 along = len > 1e-6 ? ab / len : vec2(0.0);
  vec2 out2 = away / max(d, 1e-6) * smoothstep(0.0, uRadius * 0.5, d);
  s.zw += (along * 0.7 + out2 * 0.8) * press;
  s.zw += (-uStiffness * s.xy - uDrag * s.zw) * uStep;
  s.xy += s.zw * uStep;
  float l = length(s.xy);
  if (l > 1.3) s.xy *= 1.3 / l;
  gl_FragColor = s;
}
#else
float heightAt(vec2 uv) { return texture2D(uPrev, uv).r * inside(uv); }

void main() {
  vec2 uv = vUv + uShift;

  float prev = texture2D(uPrev, uv).g * inside(uv);
  float l = heightAt(uv - vec2(uTexel.x, 0.0));
  float r = heightAt(uv + vec2(uTexel.x, 0.0));
  float d = heightAt(uv - vec2(0.0, uTexel.y));
  float u = heightAt(uv + vec2(0.0, uTexel.y));
  float cur = heightAt(uv);

  // discrete wave equation
  float h = (l + r + d + u) * 0.5 - prev;
  h *= uDamping;

  // the pointer presses a soft line into the water along its path
  float dist = segDist(vUv, uA, uB);
  h -= uForce * exp(-(dist * dist) / (uRadius * uRadius));

  // fade towards the grid border so nothing reflects off the edges
  vec2 e = smoothstep(0.0, 0.04, vUv) * smoothstep(1.0, 0.96, vUv);
  h *= mix(0.9, 1.0, e.x * e.y);

  gl_FragColor = vec4(h, cur, 0.0, 1.0);
}
#endif
