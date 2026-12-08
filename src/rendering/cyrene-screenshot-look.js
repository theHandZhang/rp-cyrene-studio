// Cyrene-only art direction for StarRail_Image_1775577975.png. These are
// Web-calibrated LINEAR multipliers, not recovered game shader parameters.
// Keep the shared autumn-reference-v1 GLSL unchanged as a selectable legacy look.
export const CYRENE_SCREENSHOT_LOOK = Object.freeze({
  id: 'cyrene-purple-reference-v2-flat-hair',
  hairLighting: 'texture-only',
  hairBrightness: 1.06, // Small linear-light lift; keep the existing RGB ratios.
  skinBrightness: 1.16, // Second small highlight-preserving lift, only within skin masks.
  referenceImage: 'StarRail_Image_1775577975.png',
  characters: Object.freeze(['cyrene']),
  hairLight: Object.freeze([.94, .54, .65]),
  neutralHairLight: Object.freeze([.88, .78, .94]),
  faceTint: Object.freeze([1.07, .77, .77]),
  skinLight: Object.freeze([1.045, .72, .70]),
  skinShadow: Object.freeze([.94, .60, .65]),
  clothLight: Object.freeze([.79, .60, .85]),
  clothShadow: Object.freeze([.64, .49, .72]),
  policy: 'Screenshot-guided Cyrene material colors; hair uses source texture and calibrated light tint only, without dynamic bands or Ramp modulation. Source-color skin/cloth selection is a conservative heuristic, not an extracted mask. No new SDF, specular, shadows, geometry, texture or bloom changes.',
});

const MATERIAL_ROLES = Object.freeze({
  Cyrene_00_Mat_Hair: 'hair', Cyrene_00_Mat_Face: 'face',
  Cyrene_00_Mat_Body_D: 'body', Cyrene_00_Mat_Body_S: 'body',
});

/** No Deco/Effect, unknown material, role mismatch or companion can opt in. */
export function cyreneScreenshotRole(record) {
  const role = MATERIAL_ROLES[record?.sourceName];
  return role && record?.role === role ? role : null;
}

const vec3 = values => `vec3(${values.map(value => value.toFixed(6)).join(', ')})`;
const look = CYRENE_SCREENSHOT_LOOK;
// Included after referenceLightingGLSL by the adult shader and the companion
// adapter. It reuses the established referenceSkinWeight and old referenceSurface
// for protected colored ornaments, without touching alpha/depth/stencil or emission.
export const cyreneScreenshotGLSL = /* glsl */`
  uniform float uScreenshotReference;
  float cyreneClothWeight(vec3 base) {
    float high = max(base.r, max(base.g, base.b));
    float low = min(base.r, min(base.g, base.b));
    return smoothstep(.25, .65, high)
      * (1.0 - smoothstep(.14, .30, high - low));
  }
  vec3 cyreneBrightenSkin(vec3 color) {
    // Lift midtones gently without hard-clipping already bright red highlights.
    // Zero/one stay fixed; gain=1 exactly restores the previous skin recipe.
    const float gain = ${look.skinBrightness.toFixed(6)};
    return color * gain / (vec3(1.0) + (gain - 1.0) * color);
  }
  vec3 cyreneScreenshotFace(vec3 color, vec3 source) {
    // Classify the ORIGINAL texel, before manual blush. Do not change iris,
    // lashes, lip ink or blush masks, and do not invent a normal-based nose shade.
    float skin = referenceSkinWeight(source);
    vec3 tinted = color * mix(vec3(1.0), ${vec3(look.faceTint)}, skin);
    return min(mix(tinted, cyreneBrightenSkin(tinted), skin), vec3(1.0));
  }
  vec3 cyreneScreenshotHair(vec3 base) {
    // Trial: remove the dynamic dark lobe AND the old Ramp contribution.
    // Preserve source-painted strand/highlight/white/blue details, not a flat
    // replacement color. The caller also bypasses the shadow control's band.
    float pink = smoothstep(.006, .045, base.r - base.g)
      * smoothstep(.001, .015, base.b - base.g);
    vec3 light = mix(${vec3(look.neutralHairLight)}, ${vec3(look.hairLight)}, pink);
    return min(base * light * ${look.hairBrightness.toFixed(6)}, vec3(1.0));
  }
  float cyreneSleeveClothWeight(vec3 base) {
    float chroma = max(base.r, max(base.g, base.b)) - min(base.r, min(base.g, base.b));
    // Narrower than the body atlas: preserve gold/pastel trim and skin-like
    // colors inside the shoulder-owned Effect components as well as ink.
    return cyreneClothWeight(base) * (1.0 - referenceSkinWeight(base))
      * (1.0 - smoothstep(.08, .18, chroma));
  }
  vec3 cyreneScreenshotFabric(vec3 base, vec3 ramp, float band) {
    return base * mix(${vec3(look.clothShadow)}, ${vec3(look.clothLight)}, band)
      * mix(vec3(1.0), ramp, .12);
  }
  vec3 cyreneScreenshotSurface(vec3 base, vec3 ramp, float band) {
    float skin = referenceSkinWeight(base);
    float cloth = cyreneClothWeight(base) * (1.0 - skin);
    // Saturated jewels/gold/dark trims retain the exact previous reference path.
    vec3 protectedColor = referenceSurface(base, ramp, band, 0.0, 0.0);
    vec3 fabric = cyreneScreenshotFabric(base, ramp, band);
    vec3 skinColor = cyreneBrightenSkin(base * mix(${vec3(look.skinShadow)}, ${vec3(look.skinLight)}, band));
    return min(mix(mix(protectedColor, fabric, cloth), skinColor, skin), vec3(1.0));
  }
`;
