/**
 * The glass mark's environment (portal-world.ts lights the mark with it): a
 * studio of bright strips and a darker horizon, so its rounded edges catch
 * crisp light and dark lines. (The low orange glow behind everything and the
 * star glints on the mark were taken out.)
 */
import * as THREE from 'three';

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
