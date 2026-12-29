// the settings portal-world.ts reads from config.js (the rest is used by the scene itself)
export const palette: { fog: import('three').Color };
export const path: { startZ: number; length: number; height: number; lookAhead: number };
export interface Level {
  name: string;
  sharp: number;
  pixels: number;
  grass: [near: number, far: number];
  msaa: number;
  reflection: number;
  reflectionGrass: number;
  reflectionEvery: number;
  taps: number;
  rays: number;
  fog: number;
}
export const render: { levels: Level[] };
export const phoneLevels: Level[];
/** lay the upright-screen layout over the settings, before the scene is built */
export function usePortrait(): void;
