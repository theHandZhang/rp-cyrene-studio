import { referenceLightingGLSL } from './reference-lighting.js';
import { companionScreenshotGLSL } from './companion-screenshot-look.js';
import { companionFrontlitGLSL } from './companion-frontlit-look.js';
import { miniFaceBlushGLSL } from './mini-face-blush.js';
import { memFaceBlushGLSL } from './mem-face-blush.js';

// Both rigs use the original unlit eye material. Keep its map, UV transforms,
// alpha test and depth path. Mini's translucent, head-bound 目影 extends over
// sclera: sample its actual tint on the moving iris receiver only.
export function bindCompanionIrisShader(material, id, iris, weights) {
  const mini = id === 'mini-cyrene';
  material.onBeforeCompile = shader => {
    shader.uniforms.uDarkEyesWeight = weights;
    shader.uniforms.uIrisAtlas = { value: iris.atlas };
    if (mini) {
      shader.uniforms.uNativeEyeShadow = { value: iris.shadow.map };
      shader.uniforms.uNativeShadowOpacity = { value: iris.shadow.opacity };
    }
    shader.vertexShader = 'attribute vec4 avatarIrisMask; varying vec4 vIrisMask;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n vIrisMask = avatarIrisMask;');
    const declarations = `varying vec4 vIrisMask;
      uniform vec2 uDarkEyesWeight; uniform vec4 uIrisAtlas;
      ${mini ? 'uniform sampler2D uNativeEyeShadow; uniform float uNativeShadowOpacity;' : ''}`;
    shader.fragmentShader = declarations + '\n' + shader.fragmentShader.replace('#include <colorspace_fragment>', `
      float eye = vIrisMask.z > 0.0 ? uDarkEyesWeight.x : uDarkEyesWeight.y;
      if (eye > 0.0) {
        float upper = 1.0 - smoothstep(.08, .59, vIrisMask.y);
        ${mini ? `
          if (vIrisMask.w > .5) {
            vec2 underUV = uIrisAtlas.xy + vIrisMask.xy * uIrisAtlas.zw;
            gl_FragColor.rgb = mix(gl_FragColor.rgb, texture2D(map, underUV).rgb, eye * .94);
          }
          vec3 nativeShadow = texture2D(uNativeEyeShadow, vec2(.875, .89)).rgb;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, nativeShadow,
            eye * upper * (uNativeShadowOpacity + .25));
        ` : `
          // Preserve the large white star. Only its small upper glints and
          // violet surround have headroom for the candidate's shadow.
          float protect = 1.0 - .70 * smoothstep(.58, .84, min(gl_FragColor.r, min(gl_FragColor.g, gl_FragColor.b)));
          gl_FragColor.rgb *= 1.0 - .56 * eye * upper * protect;
        `}
      }
      #include <colorspace_fragment>`);
  };
  material.customProgramCacheKey = () => 'companion-iris-' + id;
}

// Shared animated surface path. NORMAL is a shading normal; it is not presented
// as the game's authored outline tangent. Original position/UV/morph data stay intact.
export const companionVertex = /* glsl */`
  // COMPANION_RENDER_V1
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform mat3 uMapTransform;
  #ifdef MINI_NECK_BLEND
    attribute vec3 miniNeckBlend; // Linear upper-neck weight and matched face-atlas UV.
    varying vec4 vMiniNeckBlend;
  #endif
  varying vec2 vCompanionUv;
  varying vec3 vCompanionNormal;
  varying vec3 vCompanionView;
  void main() {
    vCompanionUv = (uMapTransform * vec3(uv, 1.0)).xy;
    #ifdef MINI_NECK_BLEND
      vMiniNeckBlend = vec4(miniNeckBlend, position.x); // Signed rest X, not view or posed X.
    #endif
    #include <morphinstance_vertex>
    #include <beginnormal_vertex>
    #include <morphnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    vCompanionNormal = normalize(transformedNormal);
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    vCompanionView = -mvPosition.xyz;
  }
`;

const surfaceSample = /* glsl */`
  // COMPANION_RENDER_V1
  uniform sampler2D uMap;
  uniform sampler2D uAlphaMap;
  uniform float uHasAlphaMap;
  uniform vec3 uBaseColor;
  uniform float uOpacity;
  uniform float uAlphaTest;
  uniform float uOpaque;
  varying vec2 vCompanionUv;
  vec4 companionTexel() {
    vec4 texel = texture2D(uMap, vCompanionUv);
    texel.rgb *= uBaseColor;
    texel.a *= uOpacity * mix(1.0, texture2D(uAlphaMap, vCompanionUv).g, uHasAlphaMap);
    if (uAlphaTest > 0.0 && texel.a < uAlphaTest) discard;
    if (uOpaque > 0.5) texel.a = 1.0;
    return texel;
  }
`;
export const companionFragment = /* glsl */`
  // COMPANION_RENDER_V1
  #include <common>
  ${surfaceSample}
  ${referenceLightingGLSL}
  ${companionScreenshotGLSL}
  ${companionFrontlitGLSL}
  uniform vec3 uReferenceLightView;
  uniform float uReferenceHair;
  uniform float uReferenceSkin;
  uniform float uHairVolumeBlend;
  uniform vec3 uHairVolumeCenter;
  uniform vec3 uHairVolumeInverseRadiiSquared;
  uniform mat4 uHairViewToHead;
  uniform mat3 uHairNormalToView;
  uniform vec2 uHairVolumeBand;
  uniform vec3 uLightView;
  uniform vec3 uRimColor;
  uniform float uToon;
  uniform float uRim;
  uniform float uPerspective;
  uniform float uShadowGain;
  uniform float uLitGain;
  uniform vec2 uRampScaleOffset;
  uniform vec2 uBandEdges;
  uniform float uHairBias;
  uniform float uIsFace;
  uniform vec3 uFaceLight;
  uniform vec2 uRimEdges;
  uniform float uEmissionPass;
  uniform float uEmissionGain;
  uniform float uFeatureOpacity;
  varying vec3 vCompanionNormal;
  varying vec3 vCompanionView;
  #if COMPANION_RENDER_ID == 1
    // Mini's real face fill also defines the neck endpoint, without body rim or
    // cheek blush. Mem's face is fur and never enters this path.
    vec3 miniFaceFill(vec3 base, vec3 source) {
      vec3 fill = base * uFaceLight;
      if (uReferenceLighting < .5) return fill;
      if (uScreenshotReference < .5) return referenceFace(fill);
      return uFrontlitReference > .5 ? cyreneFrontlitFace(fill, source) : cyreneScreenshotFace(fill, source);
    }
  #endif
  #ifdef MINI_FACE_BLUSH
    ${miniFaceBlushGLSL}
  #elif defined(MEM_FACE_BLUSH)
    ${memFaceBlushGLSL}
  #endif
  #ifdef MINI_NECK_BLEND
    varying vec4 vMiniNeckBlend;
    uniform sampler2D uMiniNeckFaceMap;
    uniform mat3 uMiniNeckFaceTransform;
    uniform vec3 uMiniNeckFaceColor;
  #endif
  void main() {
    vec4 texel = companionTexel();
    #if COMPANION_RENDER_ID == 1
      // Keep palette selection anchored to the unmodified skin texel.
      vec3 faceSource = texel.rgb;
      #ifdef MINI_FACE_BLUSH
        if (uEmissionPass < .5 && uCheekWeight > 0.0) texel.rgb = miniFaceBlush(texel.rgb, vCompanionUv);
      #endif
    #elif defined(MEM_FACE_BLUSH)
      if (uEmissionPass < .5 && uCheekWeight > 0.0) texel.rgb = memFaceBlush(texel.rgb, vCompanionUv);
    #endif
    vec3 N = normalize(vCompanionNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 V = uPerspective > 0.5 ? normalize(vCompanionView) : vec3(0.0, 0.0, 1.0);
    float facing = clamp(dot(N, V), 0.0, 1.0);
    float lambert = dot(N, normalize(uLightView)) * 0.5 + 0.5;
    // Match the adult's band/gains with neutral LightMap.G (.5). Companions
    // have no verified game ramps: retain their own source hue, do not borrow maps.
    float coord = clamp(lambert * uRampScaleOffset.x + uRampScaleOffset.y + uHairBias, 0.001, 0.999);
    float footprint = fwidth(coord);
    float softBand = controlledLightBand(coord, uBandEdges, footprint);
    float lightingBand = softBand;
    // Adult faces use constant warm light, not the body gain or normal shadow.
    vec3 light = uIsFace > 0.5 ? uFaceLight : vec3(mix(uShadowGain, uLitGain, softBand));
    vec3 shaded = texel.rgb * mix(vec3(1.0), light, uToon);
    #if COMPANION_RENDER_ID == 1
    if (uToon > .5 && uIsFace > .5) shaded = miniFaceFill(texel.rgb, faceSource);
    else
    #endif
    if (uReferenceLighting > .5 && uToon > .5) {
      float referenceLambert = dot(N, normalize(uReferenceLightView)) * .5 + .5;
      float band = referenceBand(referenceLambert, 0.0);
      vec3 frontlitNormal = N;
      if ((uScreenshotReference < .5 || uFrontlitReference > .5) && uReferenceHair > .5 && uHairVolumeBlend > 0.0) {
        vec3 headPosition = (uHairViewToHead * vec4(-vCompanionView, 1.0)).xyz;
        vec3 gradient = (headPosition - uHairVolumeCenter) * uHairVolumeInverseRadiiSquared;
        // Normalize only nondegenerate gradients. Outlines/rim retain original
        // normals; only diffuse lighting borrows the smooth head-local volume.
        if (dot(gradient, gradient) > 0.000001) {
          vec3 volumeNormal = normalize(uHairNormalToView * normalize(gradient));
          vec3 diffuseNormal = normalize(mix(N, volumeNormal, uHairVolumeBlend));
          frontlitNormal = diffuseNormal;
          float diffuse = dot(diffuseNormal, normalize(uReferenceLightView)) * .5 + .5;
          float aa = max(fwidth(diffuse), .003);
          band = controlledLightBand(diffuse, uHairVolumeBand, aa);
        }
      }
      #if COMPANION_RENDER_ID == 1
      lightingBand = band;
      // Preserve the old mini recipe exactly when the new adaptation is off;
      // saturated garment details also retain this path rather than adult tint.
      shaded = uReferenceSkin > .5 ? min(texel.rgb * mix(vec3(.99, .69, .70), vec3(1.065, .985, .965), band), vec3(1.0))
        : referenceSurface(texel.rgb, vec3(1.0), band, uReferenceHair, 1.0);
      #endif
      if (uScreenshotReference > .5) {
        shaded = uFrontlitReference > .5
          ? companionFrontlitColor(texel.rgb, shaded, uFaceLight, band, frontlitNormal, normalize(uReferenceLightView))
          : companionScreenshotColor(texel.rgb, shaded, uFaceLight, band);
        if (uScreenshotRole == 1.0 || uScreenshotRole == 5.0) lightingBand = uFrontlitReference > .5 && uScreenshotRole == 1.0 ? band : 1.0;
        else if (uScreenshotRole == 4.0) lightingBand = mix(lightingBand, band, companionClothWeight(texel.rgb));
        else lightingBand = band;
      }
    }
    if (uToon > .5) shaded = controlledLightColor(shaded, uIsFace > .5 ? 1.0 : lightingBand);
    float edge = smoothstep(uRimEdges.x, uRimEdges.y, 1.0 - facing);
    float litEdge = smoothstep(-0.28, 0.68, dot(N, normalize(uLightView)));
    // Narrow source-colored rim, not an additive pale wash. Black stays black;
    // headroom also protects white when users enable rim with toon disabled.
    shaded += texel.rgb * uRimColor * uRim * edge * litEdge * (vec3(1.0) - clamp(shaded, 0.0, 1.0));
    #ifdef MINI_NECK_BLEND
      if (uToon > .5 && uEmissionPass < .5) {
        // One skin vertex straddles two distant facial UVs. Differentiate the
        // continuous left UV before choosing a half; otherwise a coarse mip
        // can bleed colored texels across the middle of the neck.
        vec2 leftUv = vMiniNeckBlend.yz;
        vec2 dx = dFdx(leftUv), dy = dFdy(leftUv);
        if (vMiniNeckBlend.x > 0.0) {
          bool right = vMiniNeckBlend.w > 0.0;
          vec2 uv = vec2(right ? 1.0 - leftUv.x : leftUv.x, leftUv.y);
          vec2 direction = vec2(right ? -1.0 : 1.0, 1.0);
          vec3 faceTexel = textureGrad(uMiniNeckFaceMap, (uMiniNeckFaceTransform * vec3(uv, 1.0)).xy,
            (uMiniNeckFaceTransform * vec3(direction * dx, 0.0)).xy,
            (uMiniNeckFaceTransform * vec3(direction * dy, 0.0)).xy).rgb * uMiniNeckFaceColor;
          vec3 faceLit = controlledLightColor(miniFaceFill(faceTexel, faceTexel), 1.0);
          shaded = mix(shaded, faceLit, smoothstep(0.0, 1.0, vMiniNeckBlend.x));
        }
      }
    #endif
    // Only an audited material is eligible. Rim never enters this path.
    vec3 color = uEmissionPass > 0.5 ? texel.rgb * uEmissionGain : shaded;
    gl_FragColor = vec4(color, texel.a * uFeatureOpacity);
    #include <colorspace_fragment>
  }
`;

export const companionOutlineVertex = /* glsl */`
  // COMPANION_RENDER_V1
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  attribute float companionEdgeScale;
  uniform mat3 uMapTransform;
  uniform vec2 uResolution;
  uniform float uWidthPixels;
  uniform float uDepthBias;
  uniform float uPerspective;
  varying vec2 vCompanionUv;
  varying float vFacing;
  void main() {
    vCompanionUv = (uMapTransform * vec3(uv, 1.0)).xy;
    #include <morphinstance_vertex>
    #include <beginnormal_vertex>
    #include <morphnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    // Do not apply FLIP_SIDED here: outward extrusion is independent of the
    // BackSide rasterization used by the shell.
    vec3 directionView = normalize(normalMatrix * objectNormal);
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    vec3 viewRay = uPerspective > 0.5 ? normalize(-mvPosition.xyz) : vec3(0.0, 0.0, 1.0);
    vFacing = abs(dot(directionView, viewRay));
    vec4 projectedDirection = projectionMatrix * vec4(directionView, 0.0);
    // Quotient derivative preserves the perspective ray's off-axis contribution.
    vec2 derivative = projectedDirection.xy * gl_Position.w - gl_Position.xy * projectedDirection.w;
    vec2 pixels = derivative * uResolution;
    float amount = length(pixels);
    float lateral = sqrt(max(0.0, 1.0 - vFacing * vFacing));
    if (amount > 0.00001 && gl_Position.w > 0.00001) {
      gl_Position.xy += pixels / amount * 2.0 * uWidthPixels * clamp(companionEdgeScale, 0.0, 2.0) * lateral / uResolution * gl_Position.w;
    }
    vec4 biased = projectionMatrix * vec4(mvPosition.xyz - vec3(0.0, 0.0, uDepthBias), 1.0);
    if (abs(biased.w) > 0.00001) gl_Position.z = biased.z / biased.w * gl_Position.w;
  }
`;
export const companionOutlineFragment = /* glsl */`
  // COMPANION_RENDER_V1
  #include <common>
  ${surfaceSample}
  uniform vec3 uInk;
  uniform float uFacingLimit;
  varying float vFacing;
  void main() {
    vec4 texel = companionTexel();
    if (vFacing > uFacingLimit) discard;
    // Softly tint source ink with the original texel, never add white to it.
    vec3 ink = uInk * 0.76 + texel.rgb * 0.055;
    gl_FragColor = vec4(ink, texel.a);
    #include <colorspace_fragment>
  }
`;
