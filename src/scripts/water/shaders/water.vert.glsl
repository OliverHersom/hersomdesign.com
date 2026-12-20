// Water vertex shader (used through three's Reflector).
// `textureMatrix` is supplied by Reflector and projects the surface
// into the mirrored camera's render target.
uniform mat4 textureMatrix;

varying vec4 vReflUv;
varying vec3 vWorld;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorld = worldPos.xyz;
  vReflUv = textureMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
