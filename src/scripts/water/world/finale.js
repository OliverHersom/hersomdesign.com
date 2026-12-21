import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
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
/* Arcades: the outline from Arch.svg (791 × 354), extruded            */
/* ------------------------------------------------------------------ */
const ARCH_W = 791;
const ARCH_H = 354;
const ARCH_PATH =
  'M791 354H749V93C749 59.3106 721.689 32 688 32C654.311 32 627 59.3106 627 93V354H577V93C577 59.3106 549.689 32 516 32C482.311 32 455 59.3106 455 93V354H405V93C405 59.3106 377.689 32 344 32C310.311 32 283 59.3106 283 93V354H233V93C233 59.3106 205.689 32 172 32C138.311 32 111 59.3106 111 93V354H61V93C61 59.3106 33.6894 32 0 32V0H791V354Z';

/** Extrude the arcade; mirror = true flips it so the solid end leg faces the river on the right too. */
function archGeometry({ height, depth }, mirror) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ARCH_W} ${ARCH_H}"><path d="${ARCH_PATH}"/></svg>`;
  const shape = SVGLoader.createShapes(new SVGLoader().parse(svg).paths[0])[0];
  const scale = height / ARCH_H;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: depth / scale, bevelEnabled: false, curveSegments: 28 });
  // SVG y points down: flip it, put the leg bottoms at y = 0 and the front face at z = 0
  geo.translate(0, -ARCH_H, -depth / scale);
  geo.scale(mirror ? -scale : scale, -scale, scale);
  if (mirror !== true) {
    // flipping one axis turns the faces inside out; put the winding back
    const idx = geo.index;
    if (idx) for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i); idx.setX(i, idx.getX(i + 2)); idx.setX(i + 2, a); }
    else {
      const p = geo.attributes.position;
      for (const name of Object.keys(geo.attributes)) {
        const a = geo.attributes[name];
        for (let i = 0; i < a.count; i += 3) for (let c = 0; c < a.itemSize; c++) {
          const t = a.getComponent(i, c); a.setComponent(i, c, a.getComponent(i + 2, c)); a.setComponent(i + 2, c, t);
        }
      }
    }
  }
  geo.computeVertexNormals();
  return geo;
}

/** White faces, warm pink in the reveals (the faces that don't look at the river). */
function archMaterial(color, glow) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = { value: glow };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uGlow;\nvarying vec3 vWN;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uGlow, (1.0 - abs(vWN.z)) * 0.85);`,
      );
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/* Finale: round platforms rising from the water, arcades either side  */
/* ------------------------------------------------------------------ */
export function createFinale({ palette, settings, pathLength }) {
  const group = new THREE.Group();
  group.position.z = settings.z;

  const wetness = { value: 0.3 };
  const plain = stepMaterial(palette.wall, palette.riser, wetness);

  // Each tier is a cylinder from below the waterline up to its top, all on one
  // centre. Every one rises on its own, the highest first, so the flight unfolds out of the water
  // instead of popping up as one piece.
  const { startY, center } = settings.steps;
  const k0 = settings.steps.scale ?? 1;
  const rise = settings.steps.rise * k0;
  const { tiers, radius, shrink } = settings.steps;
  const radii = Array.from({ length: Math.max(1, Math.round(tiers)) }, (_, i) => Math.max(0.5, radius - i * shrink) * k0);
  const x = center[0];
  const z = center[1] * k0; // scaled around the front edge, so the stack grows backwards
  const bottom = -3;
  const pieces = [];
  radii.forEach((r, k) => {
    const top = startY + (k + 1) * rise;
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, top - bottom, Math.max(48, Math.round(r * 16))), plain);
    disc.position.set(x, (top + bottom) / 2, z);
    group.add(disc);
    pieces.push({ mesh: disc, y: disc.position.y, top, lead: (k + 1) / radii.length, circle: [x, settings.z + z, r] });
  });
  const platformTop = pieces[pieces.length - 1].top;

  // Arcades left and right, standing in the water; they don't rise, they're
  // already there in the distance
  const A = settings.arches;
  const arcades = new THREE.Group();
  if (A) {
    const mat = archMaterial(palette.wall, palette.wallGlow);
    const size = { height: A.height * (A.scale ?? 1), depth: A.depth };
    const width = (size.height / ARCH_H) * ARCH_W;
    const turn = THREE.MathUtils.degToRad(A.rotation ?? 0);
    // each arcade hangs from a pivot at its inner leg, so rotating swings the outer end
    [-1, 1].forEach((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * A.inner, -A.sink, settings.z + A.z);
      pivot.rotation.y = -side * turn;
      // the plain shape has its open half arch at the left and the solid leg at the right
      const mirror = side > 0 !== !!A.flip;
      const mesh = new THREE.Mesh(archGeometry(size, mirror), mat);
      // place it so it reaches outward from the pivot: [-width, 0] on the left, [0, width] on the right
      mesh.position.x = (side < 0 ? -width : 0) - (mirror ? -width : 0);
      pivot.add(mesh);
      arcades.add(pivot);
    });
  }

  /* -------------------------------------------------------------
   * Drop your own models onto the landing here, e.g.
   *   gltf.scene.position.set(landingX, platformTop, landingZ);
   *   group.add(gltf.scene);
   * ------------------------------------------------------------- */

  // What the water needs to know: the round footprints that are out of the water
  // (for the contact line and the origin of the waves) and up to 4 travelling
  // swells (x = start time, y = amplitude).
  const water = {
    discs: pieces.map(() => new THREE.Vector3(0, 0, 0)),
    contact: 0,
    swells: Array.from({ length: 4 }, () => new THREE.Vector4(-1e3, 0, 0, 0)),
  };
  const wave = settings.wave;
  let lastP = 0;
  let pending = 0;
  let slot = 0;

  return {
    group,
    arcades,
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

      pieces.forEach((piece, i) => {
        const start = (1 - piece.lead) * spread;
        const local = smoothstep(0, 1, (p - start) / (1 - spread));
        const sink = piece.top + 0.6; // just enough to hide it fully below the surface
        piece.mesh.position.y = piece.y - (1 - local) * sink;
        // only platforms that have broken the surface touch the water
        const out = piece.mesh.position.y + (piece.top - piece.y) > 0;
        water.discs[i].set(piece.circle[0], piece.circle[1], out ? piece.circle[2] : 0);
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
