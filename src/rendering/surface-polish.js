// Adult style quality, independent of palette/light settings. Daylight/sunset
// retain their accepted values. Classic improves highlights without diffusion;
// stage restricts the new effect to the lit side of directional surfaces.
const profile = (id, knee, strength, maxLift, stepCssPixels, low, high, referenceLighting = true, litOnly = false) => Object.freeze({
  id: `cyrene-${id}-surface-polish-v1`, profile: id, highlightKnee: knee, referenceLighting, litOnly,
  threshold: Object.freeze([low, high]),
  diffusion: Object.freeze({ id: `${id}-light-tinted-diffusion-v1`, mode: 'light-tinted', strength, maxLift, stepCssPixels }),
});
export const SURFACE_POLISH_PROFILES = Object.freeze({
  daylight: profile('daylight', .78, .10, .035, 2.8, .28, .72),
  sunset: profile('sunset', .76, .085, .030, 3.2, .24, .64),
  warm: profile('warm', .80, .085, .030, 3.0, .26, .68),
  moonlight: profile('moonlight', .66, .055, .012, 2.8, .18, .50),
  stage: profile('stage', .78, .080, .025, 2.4, .30, .76, true, true),
  classic: profile('classic', .68, 0, 0, 2.8, .28, .72, false),
});
export const surfacePolishProfile = id => typeof id === 'string' && Object.hasOwn(SURFACE_POLISH_PROFILES, id) ? SURFACE_POLISH_PROFILES[id] : null;
export const validSurfacePolish = id => id === 'off' || surfacePolishProfile(id) !== null;
export function surfacePolishMatchesRecipe(id, features) {
  const p = surfacePolishProfile(id);
  return Boolean(p && (p.referenceLighting
    ? features.referenceLighting && features.screenshotReference && !features.frontlitReference
    : features.referenceLighting === false));
}
export const SURFACE_POLISH_POLICY = 'Adult style quality: original palettes/lights and hue-preserving highlights after lighting; optional masked light-tinted surface diffusion. Dim moonlight, lit-side-only stage, no diffusion for classic. No new face/iris/blush/ink treatment, hair bands, specular, geometry, alpha or laurel bloom.';

// The donor energy already follows light intensity. Normalize only the tint,
// never divide by intensity (which could create glow when illumination is zero).
export function normalizedLightTint(rgb) {
  const peak = Math.max(...rgb);
  return peak > 0 ? rgb.map(v => v / peak) : [0, 0, 0];
}

export const surfacePolishGLSL = /* glsl */`
  uniform float uSurfacePolish;
  uniform float uSurfacePolishKnee;
  uniform vec2 uSurfacePolishThreshold;
  uniform float uSurfacePolishLitOnly;
  uniform float uSurfacePolishSleeve;
  float surfacePolishLitMask(float mask, float band) {
    if (uSurfacePolishLitOnly > .5) return mask * smoothstep(.25, .85, band);
    return mask;
  }
  float surfacePolishMask(vec3 source, float hair, float body, float sleeve) {
    float cloth = cyreneClothWeight(source) * (1.0 - referenceSkinWeight(source));
    return clamp(hair + body * cloth + sleeve * cyreneSleeveClothWeight(source), 0.0, 1.0);
  }
  vec3 surfacePolishHighlight(vec3 color, float mask) {
    float peak = max(color.r, max(color.g, color.b));
    if (peak <= uSurfacePolishKnee || mask <= 0.0) return color;
    float excess = peak - uSurfacePolishKnee;
    float shoulder = uSurfacePolishKnee + excess / (1.0 + excess / (1.0 - uSurfacePolishKnee));
    // ONE scale for all channels: don't turn a colored highlight into white.
    return color * mix(1.0, shoulder / peak, mask);
  }
  vec3 surfacePolishSource(vec3 color, float mask) {
    float luminance = dot(max(color, vec3(0.0)), vec3(.2126, .7152, .0722));
    float energy = smoothstep(uSurfacePolishThreshold.x, uSurfacePolishThreshold.y, luminance) * min(luminance, 1.0);
    return vec3(energy * mask, mask, 0.0);
  }
`;

// Separate from the accepted frontlit composite: that preset keeps the exact
// previous program and white-headroom math. Render targets/blur are shared.
export const surfacePolishComposite = /* glsl */`
  uniform sampler2D uBeauty;
  uniform sampler2D uBloom;
  uniform sampler2D uSurfaceSource;
  uniform sampler2D uSurfaceBlur;
  uniform float uBloomStrength;
  uniform float uDiffusionStrength;
  uniform float uDiffusionMaxLift;
  uniform vec3 uDiffusionTint;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(uBeauty, vUv);
    float mask = clamp(texture2D(uSurfaceSource, vUv).g, 0.0, 1.0);
    float light = min(texture2D(uSurfaceBlur, vUv).r * uDiffusionStrength, uDiffusionMaxLift) * mask;
    // Fall toward the current light's chromaticity, NOT white. Never darken
    // channels that are already above that target or change original coverage.
    base.rgb += max(uDiffusionTint * base.a - base.rgb, vec3(0.0)) * light;
    vec3 glow = texture2D(uBloom, vUv).rgb * uBloomStrength;
    float coverage = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 1.0);
    float alpha = base.a + (1.0 - base.a) * coverage;
    vec3 color = (base.rgb + glow) / max(alpha, 0.00001);
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
    #include <premultiplied_alpha_fragment>
  }
`;
