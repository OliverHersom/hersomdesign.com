import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import vertexShader from '../shaders/water.vert.glsl?raw';
import fragmentShader from '../shaders/water.frag.glsl?raw';

/**
 * Reflective water plane at y = 0.
 * three's Reflector renders the scene from a mirrored camera each frame;
 * the custom shader then ripples, tints and fogs that reflection.
 */
export function createWater({ palette, sunDirection, fog, wind, settings, trail, swell, pixelRatio = 1 }) {
  let scale = 0.8;
  const size = (ratio = pixelRatio) => {
    const dpr = ratio * scale;
    return { w: Math.round(innerWidth * dpr), h: Math.round(innerHeight * dpr) };
  };
  const { w, h } = size();

  const mesh = new Reflector(new THREE.PlaneGeometry(800, 800), {
    textureWidth: w,
    textureHeight: h,
    clipBias: 0.002,
    multisample: 0,
    shader: {
      name: 'WaterShader',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        uTime: { value: 0 },
        uDeep: { value: palette.waterDeep },
        uFogColor: { value: palette.fog },
        uFogNear: { value: fog.near },
        uFogFar: { value: fog.far },
        uSunDir: { value: sunDirection },
        uSunColor: { value: palette.sun },
        uWindDir: { value: wind.direction },
        uWaveScale: { value: settings.waveScale },
        uWaveSpeed: { value: settings.waveSpeed },
        uNormalStrength: { value: settings.normalStrength },
        uDistortion: { value: settings.distortion },
        uBlur: { value: settings.blur },
        uChroma: { value: settings.chroma },
        uIridescence: { value: settings.iridescence },
        uMinReflect: { value: settings.minReflect },
        uTrail: { value: null },
        uTrailCenter: { value: trail.center },
        uTrailSize: { value: trail.size },
        uTrailTexel: { value: 1 / trail.resolution },
        uTrailStrength: { value: trail.strength },
        uCausticStrength: { value: settings.caustics.strength },
        uCausticScale: { value: settings.caustics.scale },
        uCausticSpeed: { value: settings.caustics.speed },
        uCausticColor: { value: palette.caustic },
        uStairDiscs: { value: Array.from({ length: 8 }, () => new THREE.Vector3()) },
        uStairContact: { value: 0 },
        uSwells: { value: Array.from({ length: 4 }, () => new THREE.Vector4(-1e3, 0, 0, 0)) },
        uSwellSpeed: { value: swell.speed },
        uSwellK: { value: (Math.PI * 2) / swell.wavelength },
      },
      vertexShader,
      fragmentShader,
    },
  });
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.z = -200; // centre the plane along the travel path

  const u = mesh.material.uniforms;
  return {
    mesh,
    uniforms: u,
    /**
     * Note: Reflector clones its uniforms, so values shared by reference elsewhere
     * (like the wake grid centre) have to be copied in every frame.
     */
    update(time, trail, finaleWater) {
      u.uTime.value = time;
      u.uStairDiscs.value.forEach((d, i) => (finaleWater.discs[i] ? d.copy(finaleWater.discs[i]) : d.set(0, 0, 0)));
      u.uStairContact.value = finaleWater.contact;
      finaleWater.swells.forEach((s, i) => u.uSwells.value[i].copy(s));
      u.uTrail.value = trail.texture; // ping-pong target changes every frame
      u.uTrailCenter.value.copy(trail.center); // grid follows the camera
    },
    /** the reflection's size against the screen; resize() must follow */
    setScale(k) {
      scale = k;
    },
    /** Run something just before / after the reflection is rendered (e.g. thin
     *  out the grass). wanted(camera): false keeps the last reflection, which
     *  still sits right: it is looked up from where it was taken. */
    wrapReflection(wanted, before, after) {
      const render = mesh.onBeforeRender;
      mesh.onBeforeRender = function (...args) {
        if (!wanted(args[2])) return;
        before();
        render.apply(this, args);
        after();
      };
    },
    resize(ratio) {
      const s = size(ratio);
      mesh.getRenderTarget().setSize(s.w, s.h);
    },
  };
}
