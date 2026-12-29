import type * as THREE from 'three';

export interface WaterScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** how much is drawn (config.render.levels); setSize() must follow */
  setQuality(level: import('./config.js').Level): void;
  setSize(width: number, height: number, pixelRatio: number): void;
  /** steer: how much the pointer sways the camera (0..1); the wake and the
   *  grass push always follow the pointer itself */
  update(progress: number, pointer: { x: number; y: number } | null, time: number, dt: number, steer?: number): void;
  render(time: number): void;
  output(): THREE.Texture;
  /** Rebuild the platforms and arches from config.finale (dev slider panel). */
  rebuildFinale(): void;
  /** the world all round the end scene, as a cube texture */
  around(): import('three').CubeTexture;
  /** The way out (the glass door), turned by spin radians, at k (0..1): its
   *  middle on screen (x, y: 0..1 from the bottom left), r (half its height, of
   *  the screen height), and the step it stands on (floor, edge); null while it
   *  is under water. */
  exit(spin: number, k: number, time: number): { x: number; y: number; r: number; floor: number; edge: number } | null;
}

export function createWaterScene(
  renderer: THREE.WebGLRenderer,
  size: { width: number; height: number; pixelRatio: number; /** phones: cheaper reflections in the silver ball */ light?: boolean },
): Promise<WaterScene>;
