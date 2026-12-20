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
}

export function createWaterScene(
  renderer: THREE.WebGLRenderer,
  size: { width: number; height: number; pixelRatio: number },
): Promise<WaterScene>;
