// A restrained optical approximation for the opt-in adult front-lit look.
// This is NOT another emissive material or a full-screen fog/blur. R stores
// highlight energy, G stores the receiving surface mask; B/alpha are unused.
// Packing the mask in RGB keeps ordinary black depth occluders valid.
export const FRONTLIT_DIFFUSION = Object.freeze({
  id: 'frontlit-masked-surface-diffusion-v1',
  strength: .12,
  maxLift: .045,
  stepCssPixels: 3.2,
  policy: 'Hair and audited neutral cloth only; source-color masks before lighting/blush. Face, skin, eyes, saturated jewels, laurel and environment excluded. Bounded linear-light highlight diffusion inside existing coverage; unchanged laurel bloom and alpha. Web approximation, not recovered game fog or specular.',
});

export const frontlitDiffusionGLSL = /* glsl */`
  uniform float uSurfaceDiffusionPass;
  vec3 frontlitDiffusionSource(vec3 color, vec3 source, float hair, float body, float sleeve) {
    float skin = referenceSkinWeight(source);
    float cloth = cyreneClothWeight(source) * (1.0 - skin);
    float mask = clamp(hair + body * cloth + sleeve * cyreneSleeveClothWeight(source), 0.0, 1.0);
    float luminance = dot(max(color, vec3(0.0)), vec3(.2126, .7152, .0722));
    float highlight = smoothstep(.58, .94, luminance) * min(luminance, 1.0);
    return vec3(highlight * mask, mask, 0.0);
  }
`;

// The unmodified old composite remains a separate material/program. Inactive
// styles neither allocate diffusion targets nor sample stale diffusion textures.
export const frontlitDiffusionComposite = /* glsl */`
  uniform sampler2D uBeauty;
  uniform sampler2D uBloom;
  uniform sampler2D uSurfaceSource;
  uniform sampler2D uSurfaceBlur;
  uniform float uBloomStrength;
  uniform float uDiffusionStrength;
  varying vec2 vUv;
  void main() {
    vec4 base = texture2D(uBeauty, vUv);
    float mask = clamp(texture2D(uSurfaceSource, vUv).g, 0.0, 1.0);
    float light = min(texture2D(uSurfaceBlur, vUv).r * uDiffusionStrength, ${FRONTLIT_DIFFUSION.maxLift.toFixed(6)}) * mask;
    // A bounded lift in linear space, not clipping/additive white on bright
    // fabric. Coverage-premultiplied RGB and the original alpha stay intact.
    base.rgb += max(vec3(base.a) - base.rgb, vec3(0.0)) * light;
    vec3 glow = texture2D(uBloom, vUv).rgb * uBloomStrength;
    float coverage = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 1.0);
    float alpha = base.a + (1.0 - base.a) * coverage;
    vec3 color = (base.rgb + glow) / max(alpha, 0.00001);
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
    #include <premultiplied_alpha_fragment>
  }
`;
