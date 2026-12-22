import type * as THREE from 'three';

export interface WaterScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  setSize(width: number, height: number, pixelRatio: number): void;
  /** steer: how much the pointer sways the camera (0..1); the wake and the
   *  grass push always follow the pointer itself */
  update(progress: number, pointer: { x: number; y: number } | null, time: number, dt: number, steer?: number): void;
  render(time: number): void;
  output(): THREE.Texture;
  /** Rebuild the platforms and arches from config.finale (dev slider panel). */
  rebuildFinale(): void;
  /** The way out at k (0..1): its disc on screen (x, y: 0..1 from the bottom
   *  left; r: of the screen height), or null while k is 0. */
  exit(k: number): { x: number; y: number; r: number } | null;
}

export function createWaterScene(
  renderer: THREE.WebGLRenderer,
  size: { width: number; height: number; pixelRatio: number },
): Promise<WaterScene>;
