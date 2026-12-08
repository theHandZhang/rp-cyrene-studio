import { lightingControlsGLSL } from './lighting-controls.js';

// Screenshot-guided Web look, deliberately separate from the pinned town recipe
// and source manifests. Linear RGB throughout; no texture, geometry, alpha,
// stencil, emission or animation changes. Not the recovered game shader.
export const REFERENCE_LOOK = Object.freeze({
  id: 'autumn-reference-v1',
  characters: Object.freeze(['cyrene', 'mini-cyrene']),
  lightDirectionWorld: Object.freeze([-.32, .68, .66]),
  policy: 'Screenshot-calibrated material lighting: pink hair, peach skin, bright fabric and colored shadows. Body skin selection is a conservative source-color heuristic, not an extracted skin mask; no SDF/specular reconstruction.',
});

// Only high-value warm source texels qualify as skin; white cloth, pink hair,
// saturated gold and colored iris pixels are excluded. On body atlases this is
// explicitly an art-direction heuristic, not a claim about LightMap channel IDs.
export const referenceLightingGLSL = /* glsl */`
  ${lightingControlsGLSL}
  uniform float uReferenceLighting;
  float referenceSkinWeight(vec3 base) {
    float r = max(base.r, 0.0001);
    return smoothstep(.42, .62, base.r)
      * smoothstep(.025, .065, base.r - base.g)
      * (1.0 - smoothstep(.01, .05, base.b - base.g))
      * smoothstep(.60, .76, base.g / r)
      * smoothstep(.52, .68, base.b / r);
  }
  float referenceBand(float lambert, float threshold) {
    float coord = lambert + threshold;
    float aa = max(fwidth(coord), .003);
    return controlledLightBand(coord, vec2(.57, .65), aa);
  }
  vec3 referenceFace(vec3 base) {
    // Preserve eyes/lashes and blush detail; no normal-based nose/cheek shadow
    // is invented in the absence of the original face SDF.
    return min(base * mix(vec3(1.0), vec3(1.035, 1.015, 1.01), referenceSkinWeight(base)), vec3(1.0));
  }
  vec3 referenceSurface(vec3 base, vec3 ramp, float band, float hair, float small) {
    if (hair > .5) {
      // The PMX mini atlas is substantially paler than the game screenshot.
      // Redistribute existing red-channel energy, not a white additive sheen.
      float pinkWeight = smoothstep(.006, .045, base.r - base.g)
        * smoothstep(.001, .015, base.b - base.g);
      vec3 pink = mix(vec3(1.0), mix(vec3(1.04, .98, 1.015), vec3(1.08, .79, .94), small), pinkWeight);
      vec3 shadow = mix(vec3(.78, .75, .86), vec3(.64, .43, .59), pinkWeight);
      vec3 shade = mix(shadow, mix(vec3(1.02), vec3(1.07, 1.02, 1.045), pinkWeight), band);
      return min(base * pink * shade * mix(vec3(1.0), ramp, .16), vec3(1.0));
    }
    float skin = referenceSkinWeight(base);
    // Retain the source ramp's hue without multiplying all white cloth and skin
    // by the old .76/.86 gray gain. The cool shade is deliberately localized.
    vec3 clothLight = mix(vec3(.70, .66, .83), vec3(1.035, 1.025, 1.055), band);
    vec3 cloth = base * clothLight * mix(vec3(1.0), ramp, .12);
    // Mini's dark purple fabric needs depth, not lower exposure on the whole
    // character. This curve preserves zero, white and gold source detailing.
    float value = max(base.r, max(base.g, base.b));
    float purple = smoothstep(.008, .035, base.b - base.g)
      * (1.0 - smoothstep(.28, .55, value)) * small;
    cloth *= mix(vec3(1.0), vec3(.78, .62, .87), purple);
    vec3 skinLight = mix(vec3(.99, .69, .70), vec3(1.065, .985, .965), band);
    return min(mix(cloth, base * skinLight, skin), vec3(1.0));
  }
`;
