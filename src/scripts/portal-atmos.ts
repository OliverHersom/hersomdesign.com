/**
 * The portal world's atmosphere (portal-world.ts adds it to its scene): light
 * around the hand and the glass mark.
 *
 *  - a low light: a large soft glow behind it all, off to the lower right.
 *  - glints: small star flares that catch on the mark's edges and twinkle.
 *  - an environment for the glass: a studio of bright strips and a darker
 *    horizon, so its rounded edges catch crisp light and dark lines.
 *
 * The low light lies behind the glass, so it is drawn with the opaque things, but blended: three.js only renders
 * opaque things into what transmissive glass shows through. The glints are
 * drawn after the glass, as usual for see-through things.
 */
import * as THREE from 'three';

/** the low light behind everything: where, how big (world units), colour, strength */
export const SUN = { pos: new THREE.Vector3(3.2, -0.9, -3.7), size: 5.5, color: '#ffb59a', strength: 0.55 };

/** star flares on the mark's edges: where on its outline (share of its box,
 *  x and y from the lower left), size (world units), colour of the halo */
export const GLINTS = {
  // (the one on the top edge was taken out: it read as a stray star)
  at: [[0.06, 0.22]] as [number, number][],
  size: 0.75,
  halo: ['#c2b4ff'],
};

const lin = (hex: string) => new THREE.Color(hex); // three converts sRGB hex to the linear working colours

// ---------------------------------------------------------------------------

const SPRITE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SUN_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOn;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float a = exp(-r * r * 3.2) * 0.85 + exp(-r * r * 22.0) * 0.6;
    vec3 col = mix(uColor, vec3(1.0), exp(-r * r * 30.0) * 0.7);
    gl_FragColor = vec4(col, a * uOn);
  }
`;

const GLINT_FRAG = /* glsl */ `
  uniform vec3 uHalo;
  uniform float uOn;
  uniform float uSpin;
  varying vec2 vUv;
  void main() {
    vec2 q = (vUv - 0.5) * 2.0;
    float c = cos(uSpin), s = sin(uSpin);
    q = mat2(c, -s, s, c) * q;
    float r = length(q);
    float core = exp(-r * r * 140.0);
    float halo = exp(-r * r * 9.0) * 0.35;
    // four long rays and four short ones
    float rays = exp(-abs(q.y) * 90.0) * exp(-abs(q.x) * 2.6) + exp(-abs(q.x) * 90.0) * exp(-abs(q.y) * 2.6);
    vec2 d = mat2(0.7071, -0.7071, 0.7071, 0.7071) * q;
    rays += (exp(-abs(d.y) * 110.0) * exp(-abs(d.x) * 7.0) + exp(-abs(d.x) * 110.0) * exp(-abs(d.y) * 7.0)) * 0.5;
    // a faint coloured ring, as a lens adds
    float ring = exp(-pow((r - 0.42) * 14.0, 2.0)) * 0.12;
    vec3 col = mix(uHalo, vec3(1.0), clamp(core * 1.5 + rays * 0.6, 0.0, 1.0));
    col += vec3(0.2, -0.05, 0.25) * ring;
    float a = clamp(core + rays * 0.8 + halo + ring, 0.0, 1.0);
    gl_FragColor = vec4(col, a * uOn);
  }
`;

/** blended like a see-through thing, but kept with the opaque ones, so the
 *  glass shows it (custom blending survives transparent: false) */
function behindGlass(m: THREE.ShaderMaterial) {
  m.transparent = false;
  m.depthWrite = false;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor;
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  return m;
}

function inFront(m: THREE.ShaderMaterial) {
  m.transparent = true;
  m.depthWrite = false;
  return m;
}

export type Atmosphere = {
  /** t: seconds; on: how much of it shows (0 → 1); glint: the flares' share;
   *  mark: the glass mark's group (its mesh is the first child) */
  update(o: { t: number; camera: THREE.PerspectiveCamera; mark: THREE.Object3D; on: number; glint: number }): void;
};

export function atmosphere(scene: THREE.Scene, reduced: boolean): Atmosphere {
  // ---- the low light ----
  const sunU = { uColor: { value: lin(SUN.color) }, uOn: { value: 0 } };
  const sun = new THREE.Mesh(
    new THREE.PlaneGeometry(SUN.size, SUN.size),
    behindGlass(new THREE.ShaderMaterial({ uniforms: sunU, vertexShader: SPRITE_VERT, fragmentShader: SUN_FRAG })),
  );
  sun.position.copy(SUN.pos);
  sun.renderOrder = 1;
  scene.add(sun);

  // ---- glints on the mark ----
  const glints = GLINTS.at.map((_, i) => {
    const u = { uHalo: { value: lin(GLINTS.halo[i % GLINTS.halo.length]) }, uOn: { value: 0 }, uSpin: { value: 0 } };
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(GLINTS.size, GLINTS.size),
      inFront(new THREE.ShaderMaterial({ uniforms: u, vertexShader: SPRITE_VERT, fragmentShader: GLINT_FRAG, depthTest: false })),
    );
    m.renderOrder = 10;
    scene.add(m);
    return { m, u, phase: i * 2.4, spot: null as THREE.Vector3 | null };
  });

  // a glint sits on the outline itself: the front-face point of the mesh
  // nearest to where GLINTS.at puts it in the outline's box
  const findSpot = (mesh: THREE.Mesh, fx: number, fy: number) => {
    const geo = mesh.geometry;
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const tx = box.min.x + (box.max.x - box.min.x) * fx;
    const ty = box.min.y + (box.max.y - box.min.y) * fy;
    const pos = geo.attributes.position;
    let best = Infinity;
    const spot = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      if (z < box.max.z - (box.max.z - box.min.z) * 0.2) continue; // front edge only
      const d = (pos.getX(i) - tx) ** 2 + (pos.getY(i) - ty) ** 2;
      if (d < best) {
        best = d;
        spot.set(pos.getX(i), pos.getY(i), z);
      }
    }
    return spot;
  };

  const v = new THREE.Vector3();
  return {
    update({ t, camera, mark, on, glint }) {
      const mesh = mark.children[0] as THREE.Mesh | undefined;
      sunU.uOn.value = SUN.strength * on;
      sun.quaternion.copy(camera.quaternion);
      glints.forEach((g, i) => {
        g.m.visible = !!mesh && glint > 0.001 && mark.visible;
        if (!g.m.visible || !mesh) return;
        g.spot ??= findSpot(mesh, ...GLINTS.at[i]);
        g.m.position.copy(mesh.localToWorld(v.copy(g.spot)));
        g.m.quaternion.copy(camera.quaternion);
        // it flares now and then, as the mark turns into the light
        const tw = reduced ? 0.6 : Math.pow(0.5 + 0.5 * Math.sin(t * 0.7 + g.phase), 3);
        g.u.uOn.value = glint * on * (0.25 + 0.75 * tw);
        g.u.uSpin.value = reduced ? 0 : t * 0.15 + g.phase;
        g.m.scale.setScalar(0.7 + 0.5 * tw);
      });
    },
  };
}

/**
 * The glass mark's environment: a soft grey studio with a darker horizon
 * and a few bright strips (overhead, a tall one to the left, a pale violet
 * panel to the right). On the mark's rounded edges they become the crisp
 * bright and dark lines that make glass read as glass.
 */
export function glassStudio(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          float y = vDir.y;
          vec3 top = vec3(0.92, 0.92, 0.95);
          vec3 mid = vec3(0.55, 0.55, 0.62);
          vec3 low = vec3(0.16, 0.16, 0.2);
          vec3 c = mix(low, mid, smoothstep(-0.6, 0.02, y));
          c = mix(c, top, smoothstep(0.05, 0.7, y));
          // a thin bright horizon line
          c += vec3(1.2) * exp(-pow(y * 28.0, 2.0)) * 0.6;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  room.add(dome);
  const strip = (w: number, h: number, pos: [number, number, number], color: THREE.Color) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  const white = new THREE.Color().setRGB(6, 6, 6);
  strip(10, 0.6, [0, 9, 3], white);
  strip(10, 0.4, [0, 8, -5], white);
  strip(0.7, 12, [-11, 0, 4], white);
  strip(0.35, 10, [10, 0, 6], white);
  strip(4, 8, [11, 1, -5], new THREE.Color().setRGB(1.6, 1.3, 3.2));
  strip(5, 1.2, [-4, -2, -11], new THREE.Color().setRGB(3.2, 2.0, 1.6));
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(room, 0.02).texture;
  pmrem.dispose();
  room.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    (m.material as THREE.Material | undefined)?.dispose();
  });
  return tex;
}
