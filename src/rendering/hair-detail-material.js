import * as THREE from 'three';
import { cyreneFrontlitInkGLSL } from './cyrene-frontlit-look.js';

// Calibrated Web presentation values, NOT recovered shader extrusion constants.
export const HAIR_DETAIL_RECIPE = Object.freeze({ widthCssPixels: 1.3, depthBiasWorld: 0.0012 });

// Shared extrusion with explicit direction/width choices; no string surgery on
// compiled GLSL. The native Hair path and its previous defaults stay unchanged.
export function contourVertexShader({ nativeDirection = true, uniformWidthMask = false } = {}) {
  return /* glsl */`
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  ${nativeDirection ? 'attribute vec3 avatarOutlineDirection;' : ''}
  attribute vec4 avatarSourceColor;
  ${uniformWidthMask ? 'uniform float uVertexWidthMask;' : ''}
  uniform vec2 uResolution;
  uniform float uWidthPixels;
  uniform float uDepthBiasWorld;
  varying vec2 vOutlineUv;
  void main() {
    vOutlineUv = uv;
    #include <morphinstance_vertex>
    ${nativeDirection ? `// Source tangent XYZ is an authored outline direction, not normal-map T.
    // Do not flip it against the shading normal or multiply by W.
    vec3 objectNormal = avatarOutlineDirection;` : `#include <beginnormal_vertex>
    #include <morphnormal_vertex>`}
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    vec3 viewDirection = normalize(normalMatrix * objectNormal);
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    vec2 direction = (projectionMatrix * vec4(viewDirection, 0.0)).xy * uResolution;
    float size = length(direction);
    float sourceWidth = ${uniformWidthMask ? 'mix(1.0, clamp(avatarSourceColor.b * 2.0, 0.0, 1.6), uVertexWidthMask)' : 'clamp(avatarSourceColor.b * 2.0, 0.0, 1.6)'};
    // Keep the XY magnitude of the 3D direction. A near camera-facing root
    // must not receive the same lateral extrusion as a grazing strand edge.
    float projectedMagnitude = length(viewDirection.xy);
    if (size > 0.00001) {
      gl_Position.xy += direction / size * (2.0 * uWidthPixels * sourceWidth * projectedMagnitude / uResolution) * gl_Position.w;
    }
    // View-depth separation after skinning; preserve the projected X/Y exactly.
    // This is explicit Web bias, not a guessed copy of Unity polygon-offset units.
    vec4 biased = projectionMatrix * vec4(mvPosition.xyz + vec3(0.0, 0.0, -uDepthBiasWorld), 1.0);
    gl_Position.z = biased.z / biased.w * gl_Position.w;
  }
`;
}
export const hairDetailVertex = contourVertexShader();
export const outlineInkFragment = /* glsl */`
  ${cyreneFrontlitInkGLSL}
  uniform vec3 uOutlineColor;
  uniform sampler2D uOutlineTex;
  uniform vec4 uOutlineST;
  uniform float uOutlineMix;
  uniform float uOutlineGain;
  varying vec2 vOutlineUv;
  void main() {
    vec3 tex = texture2D(uOutlineTex, vOutlineUv * uOutlineST.xy + uOutlineST.zw).rgb;
    vec3 ink = uOutlineColor * mix(vec3(1.0), tex, uOutlineMix) * uOutlineGain;
    gl_FragColor = vec4(cyreneFrontlitInk(ink), 1.0);
    #include <colorspace_fragment>
  }
`;

export function createHairDetailMaterial(outlineMaterial, tuning = HAIR_DETAIL_RECIPE) {
  const uniforms = {};
  for (const name of ['uOutlineColor', 'uOutlineTex', 'uOutlineST', 'uOutlineMix', 'uOutlineGain']) {
    uniforms[name] = { value: outlineMaterial.uniforms[name].value };
  }
  Object.assign(uniforms, {
    uFrontlitInk: outlineMaterial.uniforms.uFrontlitInk ?? { value: 0 },
    uFrontlitInkColor: outlineMaterial.uniforms.uFrontlitInkColor ?? { value: new THREE.Color() },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uWidthPixels: { value: tuning.widthCssPixels },
    uDepthBiasWorld: { value: tuning.depthBiasWorld },
  });
  return new THREE.ShaderMaterial({
    name: 'Hair / native-direction internal strands, Web occlusion policy',
    uniforms, vertexShader: hairDetailVertex, fragmentShader: outlineInkFragment,
    side: THREE.BackSide, depthTest: true, depthFunc: THREE.LessEqualDepth, depthWrite: true,
    transparent: false, toneMapped: false,
    // Only pixels where the nearest base surface IS Hair. This does not replace
    // the v05 exterior shell and cannot draw onto face/skin/background pixels.
    stencilWrite: true, stencilRef: 3, stencilFunc: THREE.EqualStencilFunc, stencilWriteMask: 0,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
  });
}

export function validHairDetailTuning(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([name, number]) => Number.isFinite(number)
    && (name === 'widthCssPixels' ? number >= 0 && number <= 3
      : name === 'depthBiasWorld' ? number >= 0 && number <= 0.005 : false));
}
