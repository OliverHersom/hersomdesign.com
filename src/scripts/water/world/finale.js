import * as THREE from 'three';
import { clamp, smoothstep } from '../utils/math.js';

/* ------------------------------------------------------------------ */
/* Material                                                            */
/* ------------------------------------------------------------------ */

/**
 * Clean matte white treads, soft blue-grey risers, and a wet sheen near the
 * waterline that dries off as the stairs settle.
 */
function stepMaterial(color, riser, wetness) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRiser = { value: riser };
    shader.uniforms.uWetHeight = wetness;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;\nvarying float vWY;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvWN = normalize(mat3(modelMatrix) * objectNormal);')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uRiser;\nuniform float uWetHeight;\nvarying vec3 vWN;\nvarying float vWY;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uRiser, clamp(vWN.z, 0.0, 1.0) * 0.8);
        // wet band just above the water, taller while the stairs are still emerging
        float wet = 1.0 - smoothstep(0.0, uWetHeight, vWY);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.84, 0.87, 0.92), wet * 0.7);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.25, wet);`,
      );
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/* Finale: wide stairs rising from the water → landing platform        */
/* ------------------------------------------------------------------ */
export function createFinale({ palette, settings, pathLength }) {
  const group = new THREE.Group();
  group.position.z = settings.z;

  const wetness = { value: 0.3 };
  const plain = stepMaterial(palette.wall, palette.riser, wetness);

  // Each step is a block from below the waterline up to its tread. Every block
  // (and the platform) rises on its own, top step first, so the flight unfolds
  // out of the water instead of popping up as one piece.
  const { count, width, rise, tread, startY } = settings.steps;
  const bottom = -3;
  const pieces = [];
  for (let k = 0; k < count; k++) {
    const top = startY + (k + 1) * rise;
    const step = new THREE.Mesh(new THREE.BoxGeometry(width, top - bottom, tread), plain);
    step.position.set(0, (top + bottom) / 2, -k * tread - tread / 2);
    group.add(step);
    pieces.push({ mesh: step, y: step.position.y, top, lead: (k + 1) / (count + 1) });
  }

  // Landing platform behind the top step
  const platformTop = startY + count * rise;
  const platformFront = -count * tread;
  const platform = new THREE.Mesh(
    new THREE.BoxGeometry(width + 20, platformTop - bottom, settings.platformDepth),
    plain,
  );
  platform.position.set(0, (platformTop + bottom) / 2, platformFront - settings.platformDepth / 2);
  group.add(platform);
  pieces.push({ mesh: platform, y: platform.position.y, top: platformTop, lead: 1 });

  /* -------------------------------------------------------------
   * Drop your own models onto the platform here, e.g.
   *   gltf.scene.position.set(0, platformTop, platformFront - 3);
   *   group.add(gltf.scene);
   * ------------------------------------------------------------- */

  // What the water needs to know: the footprint (for the contact line and the
  // origin of the waves) and up to 4 travelling swells (x = start time, y = amplitude).
  const depth = count * tread + settings.platformDepth;
  const water = {
    box: new THREE.Vector4(0, settings.z - depth / 2, (width + 20) / 2, depth / 2),
    contact: 0,
    swells: Array.from({ length: 4 }, () => new THREE.Vector4(-1e3, 0, 0, 0)),
  };
  const wave = settings.wave;
  let lastP = 0;
  let pending = 0;
  let slot = 0;

  return {
    group,
    platformTop,
    water,
    /** Raise the stairs out of the water over the last part of the scroll. */
    update(travel, time) {
      if (!settings.riseFromWater) return;
      // linear progress over the rise; each piece adds its own gentle ease below
      const p = clamp((travel - (pathLength - settings.riseDistance)) / (settings.riseDistance - 1));
      // stagger spreads out when the pieces start (top first), but every piece
      // always takes at least half of the rise to come up, so none pops up suddenly
      const spread = clamp(settings.stagger) * 0.5;

      pieces.forEach((piece) => {
        const start = (1 - piece.lead) * spread;
        const local = smoothstep(0, 1, (p - start) / (1 - spread));
        const sink = piece.top + 0.6; // just enough to hide it fully below the surface
        piece.mesh.position.y = piece.y - (1 - local) * sink;
      });
      group.visible = p > 0.001;
      wetness.value = 0.25 + (1 - p) * 1.6; // dries as it settles
      water.contact = smoothstep(0.02, 0.2, p);

      // While the stairs push up through the surface, send swells rolling forward
      const dp = p - lastP;
      lastP = p;
      if (dp > 0 && p < 0.995) {
        pending += dp;
        if (pending >= wave.every) {
          pending = 0;
          water.swells[slot].set(time, wave.amplitude * (1.2 - p * 0.5), 0, 0);
          slot = (slot + 1) % water.swells.length;
        }
      } else if (dp < 0) {
        pending = 0;
      }
    },
  };
}
