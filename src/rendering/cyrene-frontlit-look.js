// Three front-lit autumn-environment captures supplied by the user. This is a
// separate, opt-in Cyrene Web recipe, NOT recovered game shader parameters.
// All multipliers below are LINEAR; the original sRGB textures stay untouched.
export const CYRENE_FRONTLIT_LOOK = Object.freeze({
  id: 'cyrene-autumn-frontlit-v3-material-depth',
  characters: Object.freeze(['cyrene']),
  referenceImages: Object.freeze([
    'StarRail_Image_1793631819.png', 'StarRail_Image_1793631836.png', 'StarRail_Image_1793631860.png',
  ]),
  hairLight: Object.freeze([1.18, .935, .975]),
  hairShadow: Object.freeze([.90, .64, .75]),
  neutralHairLight: Object.freeze([1.12, 1.10, 1.16]),
  faceTint: Object.freeze([1.09, 1.195, 1.14]),
  skinLight: Object.freeze([1.08, 1.10, 1.025]),
  skinShadow: Object.freeze([1.02, .88, .86]),
  clothLight: Object.freeze([1.17, 1.16, 1.16]),
  clothShadow: Object.freeze([.79, .69, .82]),
  sharedPaletteId: 'cyrene-autumn-frontlit-v2-soft-light',
  hairDepth: Object.freeze({ shadowLinear: Object.freeze([.98, .59, .73]), ribbonLift: .40 }),
  bounce: Object.freeze({ tintLinear: Object.freeze([1, .85, .72]), strength: .065 }),
  nose: Object.freeze({ tintLinear: Object.freeze([1, .79, .75]), strength: .8, lineTintLinear: Object.freeze([.68, .28, .20]), lineStrength: 1.35 }),
  lipInk: Object.freeze({ tintLinear: Object.freeze([.90, .37, .28]), mix: .72 }),
  featureInk: Object.freeze({ tintLinear: Object.freeze([.70, .08, .08]), mix: .20 }),
  outline: Object.freeze({ hair: '#db82ad', body: '#b6a9c2', face: '#bb9289', mix: .12 }),
  policy: 'Three-view Web art direction, not recovered game shading. Source-color skin/cloth heuristic, not an extracted mask. Adult-only hash-bound nose FaceMap window, lip ink and pearl ornaments; painted hair ribbon response and bounded warm edge fill. Constant cheek/forehead fill, unchanged eyes, laurel bloom, outline width, coverage and original assets; no full face SDF, cast shadows or scene IBL.',
});
const vec3 = values => `vec3(${values.map(value => value.toFixed(6)).join(', ')})`;
const look = CYRENE_FRONTLIT_LOOK;

// Adult shader only, after referenceLightingGLSL and cyreneScreenshotGLSL.
// Reuse their conservative selectors, NOT their warm/purple palette. No alpha,
// framebuffer, depth, stencil or emission operations belong in this module.
export const cyreneFrontlitGLSL = /* glsl */`
  uniform float uFrontlitReference;
  vec3 cyreneFrontlitHighlight(vec3 color) {
    // Identity below the highlight knee; a smooth asymptote above it, rather
    // than flat RGB clipping. Only hair/fabric opt in, never face/iris/blush.
    vec3 excess = max(color - vec3(.94), vec3(0.0));
    return min(color, vec3(.94)) + excess / (vec3(1.0) + excess / .06);
  }
  vec3 cyreneFrontlitFace(vec3 color, vec3 source) {
    // Original texel owns selection, so manual blush cannot move its boundary.
    // Keep constant facial fill rather than shading nose/cheeks from mesh normals.
    return min(color * mix(vec3(1.0), ${vec3(look.faceTint)}, referenceSkinWeight(source)), vec3(1.0));
  }
  vec3 cyreneFrontlitFeatureInk(vec3 color) {
    // Only the already-audited brow/upper-lash islands call this. Match the
    // reference's warm wine ink, not a global black lift on iris or face skin.
    float dark = 1.0 - smoothstep(.055, .17, dot(color, vec3(.2126, .7152, .0722)));
    return mix(color, ${vec3(look.featureInk.tintLinear)}, ${look.featureInk.mix.toFixed(6)} * dark);
  }
  vec3 cyreneFrontlitHair(vec3 base, vec3 normalWorld, vec3 lightWorld) {
    float pink = smoothstep(.006, .045, base.r - base.g)
      * smoothstep(.001, .015, base.b - base.g);
    float coord = dot(normalWorld, lightWorld) * .5 + .5;
    // Broad, low-contrast diffuse shading; no old LightMap threshold/Ramp dark
    // lobes, no screen-space highlight. Painted strand ribbons stay in the texture.
    float band = controlledLightBand(coord, vec2(.54, .78), fwidth(coord));
    vec3 tint = mix(${vec3(look.neutralHairLight)},
      mix(${vec3(look.hairShadow)}, ${vec3(look.hairLight)}, band), pink);
    return cyreneFrontlitHighlight(base * tint);
  }
  vec3 cyreneFrontlitFabric(vec3 base, vec3 ramp, float band) {
    // Keep a broad shadow under the white fabric instead of washing out all
    // volume. The soft knee preserves texture variations in its pearl highlights.
    float fabricBand = pow(max(band, 0.0), 1.35);
    return cyreneFrontlitHighlight(base * mix(${vec3(look.clothShadow)}, ${vec3(look.clothLight)}, fabricBand)
      * mix(vec3(1.0), ramp, .035));
  }
  vec3 cyreneFrontlitSurface(vec3 base, vec3 ramp, float band) {
    float skin = referenceSkinWeight(base);
    float cloth = cyreneClothWeight(base) * (1.0 - skin);
    vec3 protectedColor = referenceSurface(base, ramp, band, 0.0, 0.0);
    vec3 fabric = cyreneFrontlitFabric(base, ramp, band);
    vec3 skinColor = base * mix(${vec3(look.skinShadow)}, ${vec3(look.skinLight)}, band);
    return min(mix(mix(protectedColor, fabric, cloth), skinColor, skin), vec3(1.0));
  }
`;

// Adult-only v3. Do not include in the companion adapter: its accepted v2
// palette/functions above remain exactly the same, including the hair response.
export const cyreneFrontlitRefinementGLSL = /* glsl */`
  vec3 cyreneFrontlitNose(vec3 color, vec2 uv, vec2 field, vec3 headLight) {
    // Source FaceMap.A/B in the verified face-skin island and a small nose UV
    // window. This local mapping is Web art direction, not a full game SDF.
    vec2 p = (uv - vec2(.5, .523)) / vec2(.042, .045);
    float region = 1.0 - smoothstep(.78, 1.0, length(p));
    float visibility = mix(.35, 1.0, smoothstep(-.2, .6, headLight.z));
    color *= mix(vec3(1.0), ${vec3(look.nose.tintLinear)}, field.x * region * visibility * ${look.nose.strength.toFixed(6)});
    return mix(color, ${vec3(look.nose.lineTintLinear)}, clamp(field.y * region * visibility * ${look.nose.lineStrength.toFixed(6)}, 0.0, .45));
  }
  vec3 cyreneFrontlitLipInk(vec3 color) {
    float ink = 1.0 - smoothstep(.55, .85, max(color.r, max(color.g, color.b)));
    return mix(color, ${vec3(look.lipInk.tintLinear)}, ink * ${look.lipInk.mix.toFixed(6)});
  }
  float cyreneFrontlitPink(vec3 base) {
    return smoothstep(.006, .045, base.r - base.g) * smoothstep(.001, .015, base.b - base.g);
  }
  vec3 cyreneFrontlitHairRefined(vec3 base, vec3 normalWorld, vec3 lightWorld, vec3 viewWorld) {
    float pink = cyreneFrontlitPink(base);
    float coord = dot(normalWorld, lightWorld) * .5 + .5;
    float band = controlledLightBand(coord, vec2(.54, .78), fwidth(coord));
    vec3 tint = mix(${vec3(look.neutralHairLight)}, mix(${vec3(look.hairDepth.shadowLinear)}, ${vec3(look.hairLight)}, band), pink);
    vec3 color = base * tint;
    // Reinforce the original painted light ribbon, never a screen-space stripe.
    // View/light response only modulates its intensity; blue/white details and
    // dark strand ink do not enter the pink highlight selection.
    float ribbon = smoothstep(.64, .82, base.g) * pink;
    vec3 halfVector = lightWorld + viewWorld;
    float sheen = pow(max(dot(normalWorld, halfVector / max(length(halfVector), .001)), 0.0), 6.0);
    color = mix(color, vec3(.99, .96, .98), ribbon * ${look.hairDepth.ribbonLift.toFixed(6)}
      * (.7 + .3 * sheen) * smoothstep(.15, .75, band));
    return cyreneFrontlitHighlight(color);
  }
  vec3 cyreneFrontlitOrnament(vec3 color, vec3 base, float band, float veil) {
    if (veil > .5) {
      float neutral = cyreneSleeveClothWeight(base);
      vec3 pearl = cyreneFrontlitHighlight(base * mix(vec3(.99, .89, .92), vec3(1.12, .96, .97), band));
      return mix(color, pearl, neutral * .92);
    }
    // Only the audited head/neck flowers. Preserve their blue-violet edges,
    // while lifting the nearly black texture seams rather than widening lines.
    float dark = 1.0 - smoothstep(.06, .22, dot(base, vec3(.2126, .7152, .0722)));
    vec3 pearl = cyreneFrontlitHighlight(base * mix(vec3(.98, .96, 1.02), vec3(1.14, 1.12, 1.10), .65 + .35 * band)
      + vec3(.055, .036, .065) * dark);
    return mix(color, pearl, .68);
  }
  vec3 cyreneFrontlitBounce(vec3 color, vec3 base, vec3 normalWorld, vec3 lightWorld, vec3 viewWorld, float mask) {
    float facing = clamp(abs(dot(normalWorld, viewWorld)), 0.0, 1.0);
    float rim = pow(1.0 - facing, 3.0) * smoothstep(-.25, .65, dot(normalWorld, lightWorld));
    // Bounded warm environment-fill approximation inside existing surfaces.
    // Not IBL, a new emissive pass, a silhouette expansion or full-screen fog.
    float lit = smoothstep(-.2, .7, dot(normalWorld, lightWorld));
    float amount = ${look.bounce.strength.toFixed(6)} * rim * mask;
    vec3 target = max(color, ${vec3(look.bounce.tintLinear)} * (.92 + .08 * lit));
    return mix(color, target, amount * smoothstep(.2, .5, max(base.r, max(base.g, base.b))));
  }
`;

// Shared by exterior, internal and occlusion contours. A single gate is shared
// by their uniforms, so style switching cannot leave mismatched bright seams.
export const cyreneFrontlitInkGLSL = /* glsl */`
  uniform float uFrontlitInk;
  uniform vec3 uFrontlitInkColor;
  vec3 cyreneFrontlitInk(vec3 ink) {
    if (uFrontlitInk > .5) return mix(ink, uFrontlitInkColor, ${look.outline.mix.toFixed(6)});
    return ink;
  }
`;
