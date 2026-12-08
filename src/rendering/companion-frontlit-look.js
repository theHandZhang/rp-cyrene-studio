import { CYRENE_FRONTLIT_LOOK, cyreneFrontlitGLSL } from './cyrene-frontlit-look.js';

// Adapt the accepted adult palette, not its topology, skin mask, ink islands or
// optical passes. Eligibility is the existing exact-SHA/name/role companion map.
export const COMPANION_FRONTLIT_LOOK = Object.freeze({
  id: 'companions-autumn-frontlit-v1',
  sourceLook: CYRENE_FRONTLIT_LOOK.sharedPaletteId,
  characters: Object.freeze(['mini-cyrene', 'mem']),
  furTint: Object.freeze([1.10, 1.035, 1.0]),
  policy: 'Adapted autumn front lighting, not independently recovered game shading: mini uses pale pink directional hair, constant cream facial fill and pearl/lilac neutral cloth; Mem keeps painted fur gradients under a mild warm texture-only tint. Exact verified companion material roles only; no borrowed adult geometry/masks, feature ink, outlines, alpha, emission or surface-diffusion changes.',
});
const vec3 = values => `vec3(${values.map(value => value.toFixed(6)).join(', ')})`;

// After referenceLightingGLSL + companionScreenshotGLSL. Shared functions use
// source texels for conservative skin/cloth selection, never camera-space masks.
export const companionFrontlitGLSL = /* glsl */`
  ${cyreneFrontlitGLSL}
  vec3 companionFrontlitSkin(vec3 base, float band) {
    return min(base * mix(${vec3(CYRENE_FRONTLIT_LOOK.skinShadow)},
      ${vec3(CYRENE_FRONTLIT_LOOK.skinLight)}, band), vec3(1.0));
  }
  vec3 companionFrontlitColor(vec3 base, vec3 previous, vec3 faceLight, float band, vec3 normalView, vec3 lightView) {
    if (uScreenshotRole == 1.0) return cyreneFrontlitHair(base, normalView, lightView);
    if (uScreenshotRole == 2.0) return companionFrontlitSkin(base, band);
    if (uScreenshotRole == 3.0) return cyreneFrontlitFace(base * faceLight, base);
    if (uScreenshotRole == 4.0 || uScreenshotRole == 6.0) {
      vec3 fabric = mix(previous, cyreneFrontlitFabric(base, vec3(1.0), band), companionClothWeight(base));
      return uScreenshotRole == 6.0 ? mix(fabric, companionFrontlitSkin(base, band), referenceSkinWeight(base)) : fabric;
    }
    // Mem's face/body are painted fur, not human skin. Keep the original spots
    // and hue differences; do not introduce head-normal shadows or white-dot glow.
    if (uScreenshotRole == 5.0) return cyreneFrontlitHighlight(base * ${vec3(COMPANION_FRONTLIT_LOOK.furTint)});
    return previous;
  }
`;
