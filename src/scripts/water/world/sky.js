import * as THREE from 'three';
import vertexShader from '../shaders/sky.vert.glsl?raw';
import fragmentShader from '../shaders/sky.frag.glsl?raw';

export function createSky({ palette, sunDirection, cloudCover = 0.38, cloudScale = 1.8 }) {
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTop: { value: palette.skyTop },
      uMid: { value: palette.skyMid },
      uHorizon: { value: palette.horizon },
      uSunColor: { value: palette.sun },
      uCloudLit: { value: palette.cloudLit },
      uCloudShadow: { value: palette.cloudShadow },
      uSunDir: { value: sunDirection },
      uTime: { value: 0 },
      uCloudCover: { value: cloudCover },
      uCloudScale: { value: cloudScale },
    },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(450, 48, 24), material);
  mesh.renderOrder = 1; // after the land and the water, so only what shows of it is drawn
  mesh.frustumCulled = false;

  return {
    mesh,
    uniforms: material.uniforms,
    update(time, camera) {
      material.uniforms.uTime.value = time;
      mesh.position.copy(camera.position); // the sky always surrounds the camera
    },
  };
}
