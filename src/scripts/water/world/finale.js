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
/* Arcades: the outline from Arch.svg (1641 × 354), extruded           */
/* ------------------------------------------------------------------ */
const ARCH_W = 1641;
const ARCH_H = 354;
const ARCH_PATH =
  'M1641 354H1608V93C1608 59.3106 1580.69 32 1547 32C1513.31 32 1486 59.3106 1486 93V354H1436V93C1436 59.3106 1408.69 32 1375 32C1341.31 32 1314 59.3106 1314 93V354H1264V93C1264 59.3106 1236.69 32 1203 32C1169.31 32 1142 59.3106 1142 93V354H1092V93C1092 59.3106 1064.69 32 1031 32C997.311 32 970 59.3106 970 93V354H920V93C920 59.3106 892.689 32 859 32C825.311 32 798 59.3106 798 93V354H748V93C748 59.3106 720.689 32 687 32C653.311 32 626 59.3106 626 93V354H576V93C576 59.3106 548.689 32 515 32C481.311 32 454 59.3106 454 93V354H404V93C404 59.3106 376.689 32 343 32C309.311 32 282 59.3106 282 93V354H232V93C232 59.3106 204.689 32 171 32C137.311 32 110 59.3106 110 93V354H60V93C60 59.6446 33.2281 32.5429 0 32.0088V0H1641V354Z';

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

/**
 * White faces, warm pink in the reveals (the faces that don't look at the
 * river), with a weathered plaster surface worked out in the shader (no
 * textures to load): soft mottling, fine grain, faint rain streaks running
 * down, a damp darker band above the water, and a slight bump from the same
 * noise. tex: { amount, bump } (config.finale.arches.texture).
 */
function archMaterial(color, glow, tex = { amount: 1, bump: 1 }) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = { value: glow };
    shader.uniforms.uTex = { value: tex.amount };
    shader.uniforms.uBump = { value: tex.bump };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWN;\nvarying vec3 vWP;\nvarying vec3 vLP;\nvarying vec3 vLN;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvWN = normalize(mat3(modelMatrix) * objectNormal);\nvLN = objectNormal;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLP = transformed;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uGlow;
        uniform float uTex;
        uniform float uBump;
        varying vec3 vWN;
        varying vec3 vWP;
        varying vec3 vLP;
        varying vec3 vLN;
        float aHash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
        float aNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(aHash(i), aHash(i + vec2(1.0, 0.0)), f.x), mix(aHash(i + vec2(0.0, 1.0)), aHash(i + 1.0), f.x), f.y);
        }
        // mottling, grain and rain streaks seen flat-on across one plane
        vec3 aPlaster(vec2 sp, float vertical) {
          float mott = aNoise(sp * 0.35) * 0.55 + aNoise(sp * 1.1 + 7.0) * 0.3 + aNoise(sp * 3.7 + 3.0) * 0.15;
          float grain = aNoise(sp * 22.0);
          float streak = vertical * aNoise(vec2(sp.x * 2.4, sp.y * 0.12)) * smoothstep(0.35, 0.9, aNoise(vec2(sp.x * 0.6, 3.0)));
          return vec3(mott, grain, streak);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uGlow, (1.0 - abs(vWN.z)) * 0.85);
        // triplanar in the arcade's own space: each face takes the pattern
        // from the plane it faces most, blended on the curves, so nothing stretches
        vec3 tw = pow(abs(normalize(vLN)), vec3(4.0));
        tw /= tw.x + tw.y + tw.z;
        vec3 pl = aPlaster(vLP.xy, 1.0) * tw.z + aPlaster(vLP.zy + 11.0, 1.0) * tw.x + aPlaster(vLP.xz + 23.0, 0.0) * tw.y;
        float mott = pl.x, grain = pl.y, streak = pl.z;
        float damp = 1.0 - smoothstep(-0.3, 2.2 + aNoise(vec2(vLP.x + vLP.z, 0.0) * 0.8) * 1.2, vWP.y);
        float shade = (mott - 0.5) * 0.09 + (grain - 0.5) * 0.035 - streak * 0.05 - damp * 0.16;
        diffuseColor.rgb *= 1.0 + shade * uTex;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.9, 0.93, 0.98), damp * 0.6 * uTex);
        float aHeight = mott * 0.7 + grain * 0.3;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - damp * 0.35 * uTex + (grain - 0.5) * 0.1, 0.3, 1.0);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // a slight bump from the same noise, without a normal map
          vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
          float dhx = dFdx(aHeight), dhy = dFdy(aHeight);
          vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
          float det = dot(dpx, r1);
          vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
          normal = normalize(abs(det) * normal - grad * 0.012 * uBump * uTex);
        }`,
      );
  };
  return mat;
}

/** The silver ball by the right arcade: mirror-like, with an oily rainbow
 *  sheen (thin-film iridescence). Its reflections come from scene.js. */
function orbMaterial(o) {
  return new THREE.MeshPhysicalMaterial({
    color: 0xeef0f6,
    metalness: 1,
    roughness: o.roughness,
    iridescence: o.oil,
    iridescenceIOR: 1.45,
    iridescenceThicknessRange: [180, 820],
    envMapIntensity: 1.1,
  });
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
    pieces.push({ mesh: disc, y: disc.position.y, top, bottom, lead: (k + 1) / radii.length, circle: [x, settings.z + z, r], radius: r });
  });
  const platformTop = pieces[pieces.length - 1].top;

  // Arcades left and right, standing in the water; they don't rise, they're
  // already there in the distance
  const A = settings.arches;
  const arcades = new THREE.Group();
  let orb = null;
  if (A) {
    const mat = archMaterial(palette.wall, palette.wallGlow, A.texture);
    const size = { height: A.height * (A.scale ?? 1), depth: A.depth };
    const width = (size.height / ARCH_H) * ARCH_W;
    const turn = THREE.MathUtils.degToRad(A.rotation ?? 0);
    // each arcade hangs from a pivot at its inner leg, so rotating swings the outer end
    [-1, 1].forEach((side) => {
      const pivot = new THREE.Group();
      pivot.position.set(side * A.inner, -A.sink - (side > 0 ? A.lowerRight ?? 0 : 0), settings.z + A.z);
      pivot.rotation.y = -side * turn;
      // the plain shape has its open half arch at the left and the solid leg at the right
      const mirror = side > 0 !== !!A.flip;
      const mesh = new THREE.Mesh(archGeometry(size, mirror), mat);
      // place it so it reaches outward from the pivot: [-width, 0] on the left, [0, width] on the right
      mesh.position.x = (side < 0 ? -width : 0) - (mirror ? -width : 0);
      pivot.add(mesh);
      arcades.add(pivot);
      // the silver ball at the river end of the right arcade
      const O = settings.orb;
      if (side > 0 && O) {
        orb = new THREE.Mesh(new THREE.SphereGeometry(O.radius, 64, 40), orbMaterial(O));
        // resting on top of the arcade's end, or floating over the water in front of it
        if (O.top) orb.position.set(O.along, size.height + O.radius * 0.92 + O.lift, -A.depth / 2);
        else orb.position.set(O.along, A.sink + O.lift + O.radius, O.out);
        orb.userData.y = orb.position.y;
        pivot.add(orb);
      }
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
    /** the platforms, bottom first: { mesh, top, bottom, radius } (things placed on one rise with it) */
    tiers: pieces,
    /** the silver ball (or null): scene.js gives it reflections of the scene */
    orb,
    platformTop,
    water,
    /** Raise the stairs out of the water over the last part of the scroll. */
    update(travel, time) {
      if (orb) orb.position.y = orb.userData.y + Math.sin(time * 0.7) * (settings.orb.bob ?? 0);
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
