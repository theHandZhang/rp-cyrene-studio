import * as THREE from 'three';
import { contourVertexShader, outlineInkFragment, HAIR_DETAIL_RECIPE } from './hair-detail-material.js';

// Supplement the v05 exterior and v06 Hair-on-Hair passes. The role stencil is
// a coverage/classification mask, NOT a self-occlusion test. Depth decides which
// surface is in front, including two islands of the same Body primitive.
export const OCCLUSION_OUTLINE_RECIPE = Object.freeze({
  body: Object.freeze({ widthCssPixels: 1.35, depthBiasWorld: 0.0012 }),
  hair: HAIR_DETAIL_RECIPE,
});

export function occlusionStencil(role) {
  // Every base surface writes bit 0. Bits 1/2 distinguish Hair=3 and Face=5.
  // Hair=3 already has a verified internal shell; its new companion accepts
  // Body=1/Face=5 but rejects Hair=3 AND background=0. Never modify these tags:
  // the eyebrow overlay later needs the original nearest-surface classification.
  if (!['hair', 'body'].includes(role)) throw new Error(`Unsupported occlusion outline role: ${role}`);
  return { stencilWrite: true, stencilRef: 1,
    stencilFunc: THREE.EqualStencilFunc, stencilFuncMask: role === 'hair' ? 3 : 255,
    stencilWriteMask: 0, stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp };
}

export function createOcclusionOutlineMaterial(outlineMaterial, role) {
  const recipe = OCCLUSION_OUTLINE_RECIPE[role];
  if (!recipe) throw new Error(`Unsupported occlusion outline role: ${role}`);
  const uniforms = {};
  for (const name of ['uOutlineColor', 'uOutlineTex', 'uOutlineST', 'uOutlineMix', 'uOutlineGain', 'uVertexWidthMask']) {
    uniforms[name] = { value: outlineMaterial.uniforms[name].value };
  }
  uniforms.uFrontlitInk = outlineMaterial.uniforms.uFrontlitInk ?? { value: 0 };
  uniforms.uFrontlitInkColor = outlineMaterial.uniforms.uFrontlitInkColor ?? { value: new THREE.Color() };
  uniforms.uResolution = { value: new THREE.Vector2(1, 1) };
  const baseline = role === 'hair' ? 1.8 : 1.65;
  const sourceWidth = outlineMaterial.userData.outlineStyle.widthCssPixels;
  const widthCssPixels = recipe.widthCssPixels * sourceWidth / baseline;
  uniforms.uWidthPixels = { value: widthCssPixels };
  uniforms.uDepthBiasWorld = { value: recipe.depthBiasWorld };
  const material = new THREE.ShaderMaterial({
    name: `${role} / depth-tested occlusion contour APPROX`, uniforms,
    vertexShader: contourVertexShader({ nativeDirection: role === 'hair', uniformWidthMask: true }),
    fragmentShader: outlineInkFragment,
    side: THREE.BackSide, depthTest: true, depthFunc: THREE.LessEqualDepth,
    depthWrite: true, transparent: false, toneMapped: false,
    ...occlusionStencil(role),
  });
  material.userData.occlusionOutlineStyle = { role, ...recipe, widthCssPixels,
    direction: role === 'hair' ? 'verified-source-tangent' : 'skinned-normal-approximation' };
  return material;
}

// Only used with the hash-bound, selected sidewall geometry. This missing edge
// also borders the background, so a whole-avatar stencil whitelist would erase
// it again. Depth testing still rejects hidden/rear surfaces; no stencil tags
// are modified. The original Hair color/width attribute is never changed.
export function createHairSidewallRepairMaterial(outlineMaterial) {
  const material = createOcclusionOutlineMaterial(outlineMaterial, 'hair');
  material.name = 'Hair / audited ear-front sidewall width repair APPROX';
  material.stencilWrite = false;
  material.userData.occlusionOutlineStyle = { ...material.userData.occlusionOutlineStyle,
    direction: 'verified-source-tangent', scope: 'audited-ear-front-sidewall', widthPolicy: 'local-positive-seam-twin; original COLOR_1 unchanged' };
  return material;
}
