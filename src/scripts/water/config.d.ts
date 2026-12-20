// the settings portal-world.ts reads from config.js (the rest is used by the scene itself)
export const palette: { fog: import('three').Color };
export const path: { startZ: number; length: number; height: number; lookAhead: number };
export const render: {
  maxPixelRatio: number;
  minPixelRatio: number;
  adaptive: boolean;
  reflectionGrass: number;
};
