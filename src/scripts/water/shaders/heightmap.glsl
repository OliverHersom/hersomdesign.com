// Cheap terrain height lookup from the baked heightmap (see world/heightmap.js).
// One texture fetch instead of evaluating the full noise terrain per vertex.
uniform sampler2D uHeightMap;
uniform vec2 uHeightMin;   // world xz of the map's corner
uniform vec2 uHeightSize;  // world size covered by the map

float sampleHeight(vec2 p) {
  vec2 uv = clamp((p - uHeightMin) / uHeightSize, 0.0, 1.0);
  return texture2D(uHeightMap, uv).r;
}
