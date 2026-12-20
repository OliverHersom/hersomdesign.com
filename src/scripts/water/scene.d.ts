import type * as THREE from 'three';

export interface WaterScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  setSize(width: number, height: number, pixelRatio: number): void;
  update(progress: number, pointer: { x: number; y: number } | null, time: number, dt: number): void;
  render(time: number): void;
  output(): THREE.Texture;
}

export function createWaterScene(
  renderer: THREE.WebGLRenderer,
  size: { width: number; height: number; pixelRatio: number },
): Promise<WaterScene>;
