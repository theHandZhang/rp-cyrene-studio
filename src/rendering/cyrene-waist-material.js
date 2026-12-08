// @ts-check
import * as T from 'three';

// The CharacterVeil numbers in this block come from 4.6.0's
// Eff_Avatar_Cyrene_00_Deco_Effect_01 with the LOD shortcut disabled.
const source = /* glsl */ `
  const float tiling = 5.5;
  const float shiningThreshold = 0.099;
  const float shiningBrightness = 3.0;
  const float shiningScale = 0.4;
  const vec3 effectColor = vec3(0.976, 1.0, 1.0);
  const vec3 effectIntensity = vec3(0.835, 0.856, 1.0);
  const float fresnelHDR = 8.574;
  const float fresnelStrength = 1.12;
  const float fresnelBSIw = 0.47;
  const float clothBloom = 0.02;
`;

// Web approximation. Keep glints fixed to the cloth while a slower red-channel
// flow and blue-channel phase modulate them at the requested animation sample.
const shade = /* glsl */ `
  vec2 tiled = vWaistUv * tiling;
  vec4 detail = texture2D(uEffect, tiled, -0.75);
  float flow = texture2D(uEffect, tiled + uSeconds * vec2(0.045, -0.085)).r;
  float pulse = 0.5 + 0.5 * cos(6.2831853 * (detail.b + 0.23 * flow + 0.31 * uSeconds));
  // The 256x2 grayscale lookup peaks near 0.25 and fades to black by 0.75.
  float shine = texture2D(uRamp, vec2(mix(0.75, 0.25, pulse), 0.5)).r;
  float flecks = smoothstep(shiningThreshold, shiningThreshold + shiningScale, detail.g);
  vec3 stars = effectColor * effectIntensity * shiningBrightness * flecks * detail.a * shine;

  float grazing = 1.0 - clamp(abs(dot(normalize(vWaistNormal), normalize(vWaistView))), 0.0, 1.0);
  float rim = smoothstep(fresnelBSIw, 1.0, grazing) * mix(0.35, 1.0, flow);
  vec3 edge = effectIntensity * (fresnelHDR * fresnelStrength * rim);

  // Independent Web gains keep broad grazing folds softer than isolated stars.
  // NormalBlending applies the atlas coverage exactly once in both targets.
  if (uEmissionPass > 0.5) {
    diffuseColor.rgb = diffuseColor.rgb * (clothBloom * 3.0) + stars * 0.32 + edge * 0.024;
  } else {
    diffuseColor.rgb += stars * 0.35 + edge * 0.012;
  }
`;

/**
 * The caller owns the textures. Both veils share the repeating UV1 atlas.
 * @param {{ map: T.Texture, effect: T.Texture, ramp: T.Texture }} textures
 */
export function createWaistMaterial({ map, effect, ramp }) {
  effect.wrapS = effect.wrapT = T.RepeatWrapping;
  effect.flipY = ramp.flipY = false;
  effect.colorSpace = ramp.colorSpace = T.NoColorSpace;
  ramp.generateMipmaps = false;
  ramp.minFilter = T.LinearFilter;
  ramp.wrapS = ramp.wrapT = T.ClampToEdgeWrapping;
  effect.needsUpdate = ramp.needsUpdate = true;
  const material = new T.MeshBasicMaterial({
    name: 'Eff_Avatar_Cyrene_00_Deco_Effect_01', map, alphaTest: 0.021,
    side: T.DoubleSide, transparent: true, depthTest: true, depthWrite: false, forceSinglePass: true,
  });
  const uEmissionPass = { value: 0 }, uSeconds = { value: 0 };
  material.defines = { CYRENE_TECHNIQUE: 1 };
  material.customProgramCacheKey = () => 'cyrene-technique-waist';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      uEmissionPass, uEffect: { value: effect }, uRamp: { value: ramp }, uSeconds,
    });
    const varying = /* glsl */ `
      varying vec3 vWaistNormal;
      varying vec3 vWaistView;
      varying vec2 vWaistUv;`;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>' + varying)
      .replace('#include <project_vertex>', `#include <project_vertex>
        #if defined(USE_SKINNING) || defined(USE_ENVMAP)
          vWaistNormal = normalize(transformedNormal);
        #else
          vWaistNormal = normalize(normalMatrix * normal);
        #endif
        vWaistView = isOrthographic ? vec3(0.0, 0.0, 1.0) : -mvPosition.xyz;
        vWaistUv = uv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${varying}
        uniform sampler2D uEffect;
        uniform sampler2D uRamp;
        uniform float uSeconds;
        uniform float uEmissionPass;
        ${source}`)
      .replace('#include <color_fragment>', '#include <color_fragment>' + shade);
  };
  return {
    material,
    /** @param {number} seconds */
    setTime(seconds) { uSeconds.value = seconds; },
    /** @param {string | null} pass */
    setRenderPass(pass, emissionEnabled = true) {
      material.visible = pass === 'beauty' || (pass === 'emission' && emissionEnabled);
      uEmissionPass.value = pass === 'emission' ? 1 : 0;
    },
  };
}
