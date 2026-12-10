import * as THREE from 'three';
import { textureSamplingPolicy, sourceFloat, outlineStyle } from './render-policy.js';
import { facialFeatureIndices, sharedSkinnedMesh } from './avatar-render-geometry.js';
import { createHairDetailMaterial, HAIR_DETAIL_RECIPE, validHairDetailTuning } from './hair-detail-material.js';
import { createOcclusionOutlineMaterial, createHairSidewallRepairMaterial } from './occlusion-outline-material.js';
import { buildHairSidewallRepair } from './hair-sidewall-repair.js';
import { buildEarBlushMask } from './ear-blush-mask.js';
import { buildAdultIris } from './iris-mask.js';
import { buildCyreneSleeveMask, CYRENE_SLEEVE_SOURCE } from './cyrene-sleeve-cloth.js';
import { buildCyreneNeckBlend, CYRENE_NECK_SOURCE } from './cyrene-neck-blend.js';
import { BLUSH_STYLE, blushStyleResponse } from './blush-style.js';
import { FACE_BLUSH_AREA, faceBlushAreaAvailable, faceBlushAreaGLSL } from './face-blush-area.js';

import { TOWN_RECIPE } from './character-lighting.js';
import { REFERENCE_LOOK, referenceLightingGLSL } from './reference-lighting.js';
import { CYRENE_SCREENSHOT_LOOK, cyreneScreenshotRole, cyreneScreenshotGLSL } from './cyrene-screenshot-look.js';
import { CYRENE_FRONTLIT_LOOK, cyreneFrontlitGLSL, cyreneFrontlitRefinementGLSL, cyreneFrontlitInkGLSL } from './cyrene-frontlit-look.js';
import { buildFrontlitDetails } from './cyrene-frontlit-details.js';
import { bindSulkyLipInk } from './sulky-lip-ink.js';
import { FRONTLIT_DIFFUSION, frontlitDiffusionGLSL } from './frontlit-diffusion.js';
import { surfacePolishGLSL, surfacePolishProfile, surfacePolishMatchesRecipe, validSurfacePolish, normalizedLightTint, SURFACE_POLISH_POLICY } from './surface-polish.js';
import { createLightingControls } from './lighting-controls.js';
export { TOWN_RECIPE } from './character-lighting.js';
const SOURCE_CHEEK_RGBA = [1, 0.5529410243034363, 0.6376699805259705, 0];
const SOURCE_CHEEK_INTENSITY = 0.27000001072883606;
const textureNames = ['_MainTex', '_LightMap', '_DiffuseRampMultiTex', '_DiffuseCoolRampMultiTex', '_FaceExpression', '_OutlineColorTex', '_FaceMap'];
const linearColor = (values) => new THREE.Color().setRGB(values[0], values[1], values[2], THREE.LinearSRGBColorSpace);
const srgbColor = (values) => new THREE.Color().setRGB(values[0], values[1], values[2], THREE.SRGBColorSpace);
const finite = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;

function floatsOf(record) {
  if (Array.isArray(record.floats)) return Object.fromEntries(record.floats.map((row) => [row.Key ?? row.name, row.Value ?? row.value]));
  return record.floats ?? {};
}
function bindingsOf(record) {
  const bindings = record.textures ?? record.textureBindings ?? {};
  if (Array.isArray(bindings)) return Object.fromEntries(bindings.map((row) => [row.property ?? row.name, row]));
  return Object.fromEntries(textureNames.map((name) => [name, bindings[name] ?? record[name]]));
}
function keywordsOf(record) {
  const value = record.keywords ?? record.header?.keywords ?? [];
  return Array.isArray(value) ? value : String(value).split(/[\s,]+/).filter(Boolean);
}
function samplingOf(record) {
  const floats = floatsOf(record);
  const keywords = keywordsOf(record);
  const declared = record.frontBackUv ?? record.frontBackUV ?? record.backfaceUV ?? record.sampling?.frontBackUv ?? {};
  const dual = declared.enabled ?? (keywords.includes('_IS_DUALFACE') || declared.back === 1);
  const front = finite(declared.front ?? floats._UVChannelFront, 0) === 1 ? 1 : 0;
  const back = dual && finite(declared.back ?? floats._UVChannelBack, 0) === 1 ? 1 : front;
  const clip = record.alphaClip ?? record.sampling?.alphaClip;
  const enabled = clip?.enabled ?? (typeof clip === 'number' || clip?.cutoff !== undefined || keywords.includes('_FRAGMENT_CLIP'));
  const cutoff = Math.max(0, Math.min(1, finite(typeof clip === 'number' ? clip : clip?.cutoff ?? floats._AlphaCutoff, 0.5)));
  return { front, back, dual, alphaClip: Boolean(enabled), cutoff };
}

// GLTF's UV v is 1 - Blender/source v. External source PNGs use flipY=false,
// like GLTFLoader. Convert the source ST, not the original UV/PNG arrays.
function sourceST(binding) {
  const scale = binding?.scale ?? [1, 1];
  const offset = binding?.offset ?? [0, 0];
  const sx = finite(scale[0], 1), sy = finite(scale[1], 1);
  return new THREE.Vector4(sx, sy, finite(offset[0], 0), 1 - sy - finite(offset[1], 0));
}
function wrapMode(value) {
  if (value === 2 || /mirror/i.test(String(value))) return THREE.MirroredRepeatWrapping;
  if (value === 0 || /repeat/i.test(String(value))) return THREE.RepeatWrapping;
  return THREE.ClampToEdgeWrapping;
}

const toonVertex = /* glsl */`
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  attribute vec2 avatarUv1;
  attribute vec2 avatarEarBlush;
  attribute float avatarSleeveCloth;
  attribute float avatarFeatureInk;
  attribute vec3 avatarFrontlitDetail;
  #ifdef CYRENE_IRIS
    attribute vec4 avatarIrisMask;
    varying vec4 vIrisMask;
  #endif
  #ifdef CYRENE_NECK_BLEND
    attribute float avatarNeckBlend;
    varying float vNeckBlend;
  #endif
  varying vec3 vFrontlitDetail;
  varying float vFeatureInk;
  varying float vSleeveCloth;
  varying vec2 vEarBlush;
  varying vec2 vAvatarUv0;
  varying vec2 vAvatarUv1;
  varying vec3 vAvatarNormalWorld;
  void main() {
    vEarBlush = avatarEarBlush;
    #ifdef CYRENE_IRIS
      vIrisMask = avatarIrisMask;
    #endif
    #ifdef CYRENE_NECK_BLEND
      vNeckBlend = avatarNeckBlend;
    #endif
    vSleeveCloth = avatarSleeveCloth;
    vFeatureInk = avatarFeatureInk;
    vFrontlitDetail = avatarFrontlitDetail;
    vAvatarUv0 = uv;
    vAvatarUv1 = avatarUv1;
    #include <morphinstance_vertex>
    #include <beginnormal_vertex>
    #include <morphnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    vAvatarNormalWorld = inverseTransformDirection(normalize(transformedNormal), viewMatrix);
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
  }
`;
const toonFragment = /* glsl */`
  #include <common>
  #ifdef CYRENE_IRIS
    varying vec4 vIrisMask;
    uniform vec2 uDarkEyesWeight;
    uniform vec2 uBrightEyesWeight;
    uniform vec4 uIrisAtlas;
  #endif
  ${referenceLightingGLSL}
  ${cyreneScreenshotGLSL}
  ${cyreneFrontlitGLSL}
  ${cyreneFrontlitRefinementGLSL}
  ${frontlitDiffusionGLSL}
  ${surfacePolishGLSL}
  uniform vec3 uReferenceLightWorld;
  uniform float uReferenceBody;
  uniform float uSleeveCloth;
  varying float vSleeveCloth;
  varying float vFeatureInk;
  varying vec3 vFrontlitDetail;
  uniform vec3 uFrontlitHeadLight;
  uniform vec3 uFrontlitViewWorld;
  uniform float uFrontlitOrnamentKind;
  uniform sampler2D uFaceMap;
  uniform vec4 uFaceMapST;
  uniform float uHasFaceMap;
  uniform sampler2D uMainTex;
  uniform sampler2D uLightMap;
  uniform sampler2D uWarmRamp;
  uniform sampler2D uCoolRamp;
  uniform sampler2D uFaceExpression;
  uniform vec4 uMainST;
  uniform vec4 uLightST;
  uniform vec4 uExpressionST;
  uniform float uFrontUv;
  uniform float uBackUv;
  uniform float uAlphaClip;
  uniform float uAlphaCutoff;
  uniform float uHasLightMap;
  uniform float uHasWarmRamp;
  uniform float uHasCoolRamp;
  uniform float uIsFace;
  uniform float uIsHair;
  uniform vec3 uLightDirectionWorld;
  uniform vec3 uFaceLight;
  uniform float uFaceGain;
  uniform float uThresholdInfluence;
  uniform vec2 uRampScaleOffset;
  uniform float uHairBias;
  uniform float uCoolMix;
  uniform float uRampRow;
  uniform vec2 uBandEdges;
  uniform vec2 uGains;
  uniform vec3 uBlushColor;
  uniform float uBlushIntensity;
  uniform float uBlushWeight;
  uniform float uEarBlushWeight;
  uniform float uEarBlushIntensity;
  uniform vec3 uStrongBlushColor;
  uniform float uFaceBlushGain;
  uniform float uFaceBlushTone;
  uniform float uFaceBlushLinearFade;
  uniform float uFaceBlushArea;
  uniform vec2 uFaceBlushAreaScale;
  uniform float uEarBlushGain;
  uniform float uEarBlushTone;
  uniform float uBlushMaxOpacity;
  varying vec2 vEarBlush;
  uniform float uHasExpression;
  uniform float uEmissionPass;
  uniform float uLaurelEmission;
  uniform float uFeatureOverlay;
  uniform float uFeatureOpacity;
  varying vec2 vAvatarUv0;
  varying vec2 vAvatarUv1;
  varying vec3 vAvatarNormalWorld;
  #ifdef CYRENE_NECK_BLEND
    varying float vNeckBlend;
  #endif
  // The actual face and the top of the neck use the same fill in every recipe.
  // Source selects the palette independently of the face's preceding blush.
  vec3 avatarFaceFill(vec3 color, vec3 source) {
    color *= uFaceLight * uFaceGain;
    if (uReferenceLighting > .5 && uFeatureOverlay < .5) {
      return uFrontlitReference > .5 ? cyreneFrontlitFace(color, source)
        : uScreenshotReference > .5 ? cyreneScreenshotFace(color, source) : referenceFace(color);
    }
    return color;
  }
  vec2 applyST(vec2 coord, vec4 st) { return coord * st.xy + st.zw; }
  ${faceBlushAreaGLSL}
  void main() {
    float channel = gl_FrontFacing ? uFrontUv : uBackUv;
    vec2 sourceUv = mix(vAvatarUv0, vAvatarUv1, channel);
    vec4 mainSample = texture2D(uMainTex, applyST(sourceUv, uMainST));
    // Opaque surviving samples keep framebuffer alpha correct even over another
    // opaque surface. A2C with fractional fragment alpha would apply coverage
    // twice on resolve and punch transparency into already covered pixels.
    if (uAlphaClip > 0.5 && mainSample.a <= uAlphaCutoff) discard;
    float coverage = 1.0;
    vec4 lightMap = texture2D(uLightMap, applyST(sourceUv, uLightST));
    // Only the audited Deco_D laurel primitive emits. A is source material-ID
    // data (79..113), NOT a recovered emission mask. This window is Web policy.
    float laurel = uLaurelEmission * smoothstep(60.0/255.0, 68.0/255.0, lightMap.a)
      * (1.0 - smoothstep(124.0/255.0, 132.0/255.0, lightMap.a));
    if (uEmissionPass > 0.5) {
      gl_FragColor = vec4(mainSample.rgb * laurel * coverage, coverage);
      return;
    }
    vec3 color = mainSample.rgb;
    float lightingBand = 1.0; // Faces retain the existing soft, direction-independent fill.
    if (uIsFace > 0.5) {
      float cheek = texture2D(uFaceExpression, applyST(vAvatarUv0, uExpressionST)).r;
      // Selected C: expand only the capped soft base field on verified skin.
      // Native decorative detail stays at its original UV/size. No work at 0%,
      // on ears/eye overlays, for unverified bindings or in the legacy path.
      if (uFaceBlushArea > .5 && uFaceBlushLinearFade > .5 && uBlushWeight > 0.0
          && vFrontlitDetail.x > .5 && vEarBlush.x < .5 && uFeatureOverlay < .5) {
        cheek = expandedFaceBlushMask(cheek, applyST(vAvatarUv0, uExpressionST));
      }
      // Enhanced face: construct the unchanged full-strength target FIRST,
      // including its local opacity cap, then fade it by the manual weight.
      // This preserves 0/100% while removing stacked gain/tint acceleration.
      // The legacy debug branch and the separate ear response remain unchanged.
      float faceActivation = uFaceBlushLinearFade > .5 ? 1.0 : uBlushWeight;
      float factor = clamp(cheek * uBlushIntensity * faceActivation * uFaceBlushGain * uHasExpression * (1.0 - vEarBlush.x), 0.0, uBlushMaxOpacity);
      factor *= uFaceBlushLinearFade > .5 ? uBlushWeight : 1.0;
      vec3 faceTint = mix(uBlushColor, uStrongBlushColor, uFaceBlushTone);
      color = mix(color, faceTint, factor);
      float earFactor = clamp(vEarBlush.y * uEarBlushWeight * uEarBlushIntensity * uEarBlushGain, 0.0, uBlushMaxOpacity);
      vec3 earTint = mix(uBlushColor, uStrongBlushColor, uEarBlushTone);
      color = mix(color, earTint, earFactor);
      color = avatarFaceFill(color, mainSample.rgb);
      if (uFrontlitReference > .5) {
        if (vFrontlitDetail.x > .5 && uHasFaceMap > .5) {
          vec4 field = texture2D(uFaceMap, applyST(vAvatarUv0, uFaceMapST));
          vec4 other = texture2D(uFaceMap, applyST(vec2(1.0 - vAvatarUv0.x, vAvatarUv0.y), uFaceMapST));
          float side = smoothstep(.10, .35, uFrontlitHeadLight.x);
          float nose = mix(1.0 - smoothstep(.03, .14, field.a), 1.0 - smoothstep(.03, .14, other.a), side);
          color = cyreneFrontlitNose(color, vAvatarUv0, vec2(nose, field.b), uFrontlitHeadLight);
        }
        if (vFrontlitDetail.y > .5) color = cyreneFrontlitLipInk(color);
        if (vFeatureInk > .5) color = cyreneFrontlitFeatureInk(color);
      }
    } else if (uFrontlitReference > .5 && uIsHair > .5) {
      vec3 normalWorld = normalize(vAvatarNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
      color = cyreneFrontlitHairRefined(mainSample.rgb, normalWorld, uReferenceLightWorld, uFrontlitViewWorld);
      lightingBand = 1.0;
    } else if (uReferenceLighting > .5 && uScreenshotReference > .5 && uIsHair > .5) {
      // The retained warm Cyrene hair look is unshaded. Do not let either light
      // direction, LightMap/Ramp or the final shadow gain reintroduce dark lobes.
      color = cyreneScreenshotHair(mainSample.rgb);
      lightingBand = 1.0; // Main-light color/intensity remain usable.
    } else if (uHasLightMap > 0.5 && uHasWarmRamp > 0.5) {
      vec3 normalWorld = normalize(vAvatarNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
      float halfLambert = dot(normalWorld, uLightDirectionWorld) * 0.5 + 0.5;
      float coord = halfLambert + (lightMap.g - 0.5) * uThresholdInfluence;
      coord = clamp(coord * uRampScaleOffset.x + uRampScaleOffset.y + uHairBias * uIsHair, 0.001, 0.999);
      // V is flipped because these original PNGs are sampled with GLTF flipY=false.
      vec2 rampUv = vec2(coord, 1.0 - uRampRow);
      vec3 warm = texture2D(uWarmRamp, rampUv).rgb;
      vec3 cool = texture2D(uCoolRamp, rampUv).rgb;
      vec3 ramp = mix(warm, cool, uCoolMix * uHasCoolRamp);
      float footprint = fwidth(coord);
      float band = controlledLightBand(coord, uBandEdges, footprint);
      lightingBand = band;
      color *= ramp * mix(uGains.x, uGains.y, band);
      if (uReferenceLighting > .5 && (uIsHair > .5 || uReferenceBody > .5)) {
        float referenceLambert = dot(normalWorld, uReferenceLightWorld) * .5 + .5;
        float referenceLit = referenceBand(referenceLambert, (lightMap.g - .5) * .18);
        lightingBand = referenceLit;
        color = uFrontlitReference > .5 ? cyreneFrontlitSurface(mainSample.rgb, ramp, referenceLit)
          : uScreenshotReference > .5 ? cyreneScreenshotSurface(mainSample.rgb, ramp, referenceLit)
          : referenceSurface(mainSample.rgb, ramp, referenceLit, uIsHair, 0.0);
      } else if (uReferenceLighting > .5 && uSleeveCloth > .5 && vSleeveCloth > .5) {
        // The Effect atlas is shared with head/waist decorations. Only the
        // hash-bound shoulder components AND neutral source cloth opt in.
        float referenceLambert = dot(normalWorld, uReferenceLightWorld) * .5 + .5;
        float referenceLit = referenceBand(referenceLambert, (lightMap.g - .5) * .18);
        float cloth = cyreneSleeveClothWeight(mainSample.rgb);
        vec3 fabric = uFrontlitReference > .5 ? cyreneFrontlitFabric(mainSample.rgb, ramp, referenceLit)
          : cyreneScreenshotFabric(mainSample.rgb, ramp, referenceLit);
        color = mix(color, fabric, cloth);
        lightingBand = mix(lightingBand, referenceLit, cloth);
      }
    }
    if (uFrontlitReference > .5 && vFrontlitDetail.z > .5 && uFrontlitOrnamentKind > .5) {
      vec3 normalWorld = normalize(vAvatarNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
      float pearlBand = referenceBand(dot(normalWorld, uReferenceLightWorld) * .5 + .5, 0.0);
      color = cyreneFrontlitOrnament(color, mainSample.rgb, pearlBand, 1.0 - step(1.5, uFrontlitOrnamentKind));
    }
    if (uFrontlitReference > .5 && uIsFace < .5) {
      vec3 normalWorld = normalize(vAvatarNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0);
      float skin = referenceSkinWeight(mainSample.rgb);
      float cloth = cyreneClothWeight(mainSample.rgb) * (1.0 - skin);
      float mask = clamp(uIsHair * cyreneFrontlitPink(mainSample.rgb) + uReferenceBody * (skin + cloth)
        + uSleeveCloth * step(.5, vSleeveCloth) * cyreneSleeveClothWeight(mainSample.rgb), 0.0, 1.0);
      color = cyreneFrontlitBounce(color, mainSample.rgb, normalWorld, uReferenceLightWorld, uFrontlitViewWorld, mask);
    }
    color = controlledLightColor(color, lightingBand);
    float polishMask = 0.0;
    if (uSurfacePolish > .5 && uIsFace < .5) {
      polishMask = surfacePolishMask(mainSample.rgb, uIsHair, uReferenceBody, uSurfacePolishSleeve * step(.5, vSleeveCloth));
      polishMask = surfacePolishLitMask(polishMask, lightingBand);
      color = surfacePolishHighlight(color, polishMask);
    }
    #ifdef CYRENE_NECK_BLEND
      // Bound to the actual skin triangles, not screen coordinates or skin tone.
      // Shape the interpolated surface-distance weight here for flat end slopes.
      float neckFill = smoothstep(0.0, 1.0, vNeckBlend);
    #endif
    if (uSurfaceDiffusionPass > .5) {
      // Same skinned geometry/UV/alpha-test/depth as beauty; nonparticipants
      // remain black occluders. Never route the source emission into this mask.
      vec3 source = vec3(0.0);
      if (uFrontlitReference > .5 && uIsFace < .5) {
        source = frontlitDiffusionSource(color, mainSample.rgb, uIsHair, uReferenceBody,
          uSleeveCloth * step(.5, vSleeveCloth));
      } else if (uSurfacePolish > .5 && uIsFace < .5) {
        source = surfacePolishSource(color, polishMask);
      }
      #ifdef CYRENE_NECK_BLEND
        // Fade only reception to the face's zero. R is the unchanged donor:
        // blurring a modified R could recolor hair/cloth OUTSIDE the neck mask.
        source.g *= 1.0 - neckFill;
      #endif
      gl_FragColor = vec4(source, coverage);
      return;
    }
    #ifdef CYRENE_NECK_BLEND
      if (neckFill > 0.0) {
        // Blend finished linear-light endpoints: the old body includes its own
        // shadow gain, bounce and polish. The face endpoint has none of those.
        vec3 faceLit = controlledLightColor(avatarFaceFill(mainSample.rgb, mainSample.rgb), 1.0);
        color = mix(color, faceLit, neckFill);
      }
    #endif
    color = mix(color, mainSample.rgb * 1.15, clamp(laurel, 0.0, 1.0));
    #ifdef CYRENE_IRIS
      float eye = vIrisMask.z > .5 ? uDarkEyesWeight.x : vIrisMask.z < -.5 ? uDarkEyesWeight.y : 0.0;
      if (eye > 0.0) {
        float upper = 1.0 - smoothstep(.08, .56, vIrisMask.y);
        if (vIrisMask.w > .5) {
          vec2 underUV = uIrisAtlas.xy + vIrisMask.xy * uIrisAtlas.zw;
          vec3 source = texture2D(uMainTex, applyST(underUV, uMainST)).rgb;
          vec3 under = controlledLightColor(avatarFaceFill(source, source), 1.0);
          color = mix(color, under, .95 * eye);
        }
        color *= 1.0 - .62 * eye * upper;
      }
      // Only the beauty pass reaches this point. In the verified iris chart
      // V grows downwards. Lift a narrow lower arc, preserving the painted pupil.
      float bright = vIrisMask.z > .5 ? uBrightEyesWeight.x : vIrisMask.z < -.5 ? uBrightEyesWeight.y : 0.0;
      if (bright > 0.0) {
        vec2 p = vIrisMask.xy - vec2(.5, .47);
        float arc = (1.0 - smoothstep(.015, .125, abs(length(p) - .345))) * smoothstep(.02, .29, p.y);
        float glow = vIrisMask.w > .5 ? .30 : .17 * arc;
        color += bright * glow * vec3(1.0, .91, .78) * (1.0 - .55 * clamp(color, 0.0, 1.0));
      }
    #endif
    gl_FragColor = vec4(color, mix(1.0, uFeatureOpacity, uFeatureOverlay));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const outlineVertex = /* glsl */`
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform vec2 uResolution;
  uniform float uWidthPixels;
  uniform float uVertexWidthMask;
  attribute vec4 avatarSourceColor;
  varying vec2 vOutlineUv;
  varying vec3 vOutlineNormal;
  void main() {
    vOutlineUv = uv;
    #include <morphinstance_vertex>
    #include <beginnormal_vertex>
    #include <morphnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    // Deliberately do not use defaultnormal_vertex's BackSide normal reversal.
    // Modest projected original shading normals, NOT the unverified tangent hull.
    vec3 viewNormal = normalize(normalMatrix * objectNormal);
    vOutlineNormal = viewNormal;
    #include <begin_vertex>
    #include <morphtarget_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    vec2 direction = (projectionMatrix * vec4(viewNormal, 0.0)).xy * uResolution;
    float size = length(direction);
    float sourceWidth = mix(1.0, clamp(avatarSourceColor.b * 2.0, 0.0, 1.6), uVertexWidthMask);
    if (size > 0.00001) gl_Position.xy += direction / size * (2.0 * uWidthPixels * sourceWidth / uResolution) * gl_Position.w;
    gl_Position.z += 0.00003 * gl_Position.w;
  }
`;
const outlineFragment = /* glsl */`
  ${cyreneFrontlitInkGLSL}
  uniform vec3 uOutlineColor;
  uniform sampler2D uOutlineTex;
  uniform vec4 uOutlineST;
  uniform float uOutlineMix;
  uniform float uFacingLimit;
  uniform float uOutlineGain;
  varying vec2 vOutlineUv;
  varying vec3 vOutlineNormal;
  void main() {
    // Only reject almost camera-facing normals. The previous .82 cutoff erased
    // most frontal fringe edges; per-role stencil still rejects self interiors.
    if (abs(normalize(vOutlineNormal).z) > uFacingLimit) discard;
    vec3 sourceColor = texture2D(uOutlineTex, vOutlineUv * uOutlineST.xy + uOutlineST.zw).rgb;
    // Original outline texture is mostly white/cyan. White must be neutral here,
    // not an additive wash that turns the native deep-pink line into pale pink.
    vec3 ink = uOutlineColor * mix(vec3(1.0), sourceColor, uOutlineMix) * uOutlineGain;
    gl_FragColor = vec4(cyreneFrontlitInk(ink), 1.0);
    #include <colorspace_fragment>
  }
`;

function markInterior(material, role = 'body') {
  material.stencilWrite = true;
  material.stencilRef = role === 'hair' ? 3 : role === 'face' ? 5 : 1;
  material.stencilFunc = THREE.AlwaysStencilFunc;
  material.stencilFail = THREE.KeepStencilOp;
  material.stencilZFail = THREE.KeepStencilOp;
  material.stencilZPass = THREE.ReplaceStencilOp;
  return material;
}

// A material slot which draws no base surface is not a capture requirement.
function drawsBaseSurface(mesh, slot) {
  for (let node = mesh; node; node = node.parent) if (!node.visible) return false;
  const { drawRange, groups } = mesh.geometry;
  if (!drawRange.count) return false;
  return !Array.isArray(mesh.material) || groups.some(group => group.materialIndex === slot
    && Math.max(drawRange.start, group.start) < Math.min(drawRange.start + drawRange.count, group.start + group.count));
}

/** Install one source-texture material per exported primitive. No old asset is changed. */
export async function installAvatarMaterials({ root, manifest, baseUrl, renderer, modelIdentity = {}, hairOutlineSource = { status: 'disabled', enabled: false }, onProgress = () => {}, onRenderPass = () => {}, onFallback }) {
  const declaredRecipe = manifest.lightingRecipe?.recipe ?? manifest.lightingRecipe ?? {};
  const recipe = { ...TOWN_RECIPE, ...declaredRecipe };
  const direction = new THREE.Vector3(...recipe.lightDirectionWorld);
  // Pinned recipe was authored in Blender Z-up; export uses Y-up/front +Z.
  if (!/gltf|y-up/i.test(recipe.lightDirectionCoordinateSystem ?? recipe.coordinateSystem ?? '')) {
    direction.set(direction.x, direction.z, -direction.y);
  }
  const lighting = createLightingControls({ direction: direction.toArray(), referenceDirection: REFERENCE_LOOK.lightDirectionWorld, reference: true });
  const warnings = [];
  const gl = renderer.getContext();
  const hasStencil = gl.getParameter(gl.STENCIL_BITS) > 0;
  if (!hasStencil) warnings.push('WebGL stencil buffer unavailable; conservative outlines disabled to avoid model-interior occlusion.');
  const skippedPasses = [];
  const materialFallbacks = [];
  const diagnostics = [];
  const materialRecords = new Map((manifest.materials ?? []).map((record) => [record.name, record]));
  const textureLoader = new THREE.TextureLoader();
  const texturePromises = new Map();
  const ownedTextures = new Set();
  const ownedMaterials = new Set();
  const customMaterials = [];
  const outlineMaterials = [];
  const assignments = [];
  const outlines = [], features = [], hairDetails = [], occlusionOutlines = [], sidewallRepairs = [];
  let sidewallRepairDiagnostics = null;
  let lastCamera = null;
  const projectedPoint = new THREE.Vector3();
  const hairDetailTuning = { ...HAIR_DETAIL_RECIPE };
  const ownedGeometries = new Set();
  const featureDiagnostics = [];
  const head = root.getObjectByName('Head_M');
  const headPosition = new THREE.Vector3(), headForward = new THREE.Vector3(), viewDirection = new THREE.Vector3();
  // Calibrate the bind-pose world +Z direction in head-local coordinates.
  root.updateMatrixWorld(true);
  const headFrontLocal = new THREE.Vector3(0, 0, 1), headRightLocal = new THREE.Vector3(1, 0, 0);
  if (head) {
    const inverse = new THREE.Matrix4().copy(head.matrixWorld).invert();
    headFrontLocal.transformDirection(inverse); headRightLocal.transformDirection(inverse);
  }
  const frontlitHeadLight = new THREE.Vector3(0, 0, 1), headRight = new THREE.Vector3(), headUp = new THREE.Vector3();
  const frontlitDetailDiagnostics = [];
  const darkEyesWeight = new THREE.Vector2();
  const brightEyesWeight = new THREE.Vector2();
  let irisReady = false;
  const hairRecord = (manifest.materials ?? []).find((record) => record.role === 'hair');
  const featureTransmission = Math.max(0, Math.min(1, 1 - sourceFloat(hairRecord, '_HairBlendWeight', 0.828)));
  let featureFacing = 0;
  const enabledFeatures = { hairBlend: true, outlines: true, emission: true, hairDetails: true, occlusionOutlines: true, sidewallRepair: true, faceBlush: true, earBlush: true, blushEnhancement: true, referenceLighting: true, screenshotReference: true, frontlitReference: false };
  if (hairOutlineSource.reason) warnings.push(`Native hair detail disabled: ${hairOutlineSource.reason}`);
  let renderPass = 'beauty', polishProfile = 'off';
  const polishUniforms = { uSurfacePolishKnee: { value: .78 }, uSurfacePolishThreshold: { value: new THREE.Vector2(.28, .72) }, uSurfacePolishLitOnly: { value: 0 } };
  let fallbackReason = null;
  let disposed = false;
  let quality = 'high';
  let pixelRatio = 1;
  let blushWeight = 0, earBlushWeight = 0;
  let lipInk = null, lipInkWeight = 0, lipInkDeltaY = 0;
  let earBlushDiagnostics = { status: 'disabled', reason: 'No verified ear skin primitive.' };
  let neckBlendDiagnostics = { status: 'disabled', reason: 'No verified Body_S neck.' };
  let sleeveClothDiagnostics = { status: 'disabled', reason: 'No verified shoulder cloth primitive.' };
  const earBlushMeshes = [];
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  ownedTextures.add(white);
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  ownedMaterials.add(hidden);

  // Use the animated vertices of the selected regions for diagnostic A/B bounds.
  function projectVertices(mesh, vertices) {
    const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, space: 'normalized-canvas' };
    for (const index of vertices) {
      mesh.getVertexPosition(index, projectedPoint).applyMatrix4(mesh.matrixWorld).project(lastCamera);
      const x = (projectedPoint.x + 1) * .5, y = (1 - projectedPoint.y) * .5;
      bounds.minX = Math.min(bounds.minX, x); bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
    }
    return bounds;
  }

  async function loadTexture(binding, property) {
    if (!binding) return null;
    const file = binding.file ?? binding.png ?? binding.texture?.file ?? binding.texture?.png;
    if (!file) return null;
    const expectedSpace = ['_LightMap', '_FaceExpression', '_FaceMap'].includes(property) ? 'linear' : 'srgb';
    const space = String(binding.colorSpace ?? expectedSpace).toLowerCase();
    const key = `${file}|${space}|${JSON.stringify(binding.wrap ?? [binding.wrapU, binding.wrapV])}|${binding.filterMode}`;
    if (!texturePromises.has(key)) {
      texturePromises.set(key, textureLoader.loadAsync(new URL(file, baseUrl).href).then((texture) => {
        if (disposed) { texture.dispose(); throw new Error('Avatar materials disposed during load'); }
        texture.name = `${property}: ${file}`;
        texture.flipY = binding.flipY === true; // default false, matching GLTFLoader + Blender glTF UV conversion
        texture.colorSpace = space === 'srgb' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        const metadata = binding.header ?? binding.texture?.header ?? {};
        texture.wrapS = wrapMode(binding.wrapU ?? binding.wrap?.u ?? metadata.wrapU);
        texture.wrapT = wrapMode(binding.wrapV ?? binding.wrap?.v ?? metadata.wrapV);
        const policy = textureSamplingPolicy(property, renderer.capabilities.getMaxAnisotropy(), quality);
        Object.assign(texture, { magFilter: policy.magFilter, minFilter: policy.minFilter,
          generateMipmaps: policy.generateMipmaps, anisotropy: policy.anisotropy });
        texture.userData.avatarProperty = property;
        texture.userData.samplingPolicy = policy.policy;
        texture.userData.sourceFilterMode = binding.filterMode ?? binding.filter ?? metadata.filterMode ?? 1;
        texture.needsUpdate = true;
        ownedTextures.add(texture);
        return texture;
      }));
    }
    return texturePromises.get(key);
  }

  const sourceMeshes = [];
  root.traverse((object) => {
    if (!object.isMesh) return;
    if (/face[_-]?mask/i.test(object.name)) {
      object.visible = false;
      skippedPasses.push({ name: object.name, reason: 'Unsupported Face_Mask custom GBuffer pass, intentionally hidden.' });
      return;
    }
    sourceMeshes.push(object);
  });
  let completed = 0;
  for (const mesh of sourceMeshes) {
    const originals = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const custom = [], fallback = [], outline = [];
    mesh.geometry.setAttribute('avatarEarBlush', new THREE.BufferAttribute(new Float32Array(mesh.geometry.getAttribute('position').count * 2), 2));
    mesh.geometry.setAttribute('avatarSleeveCloth', new THREE.BufferAttribute(new Float32Array(mesh.geometry.getAttribute('position').count), 1));
    mesh.geometry.setAttribute('avatarFeatureInk', new THREE.BufferAttribute(new Float32Array(mesh.geometry.getAttribute('position').count), 1));
    mesh.geometry.setAttribute('avatarFrontlitDetail', new THREE.BufferAttribute(new Float32Array(mesh.geometry.getAttribute('position').count * 3), 3));
    let neckBlendEnabled = false;
    let iris = null;
    let frontlitDetails = { enabled: false };
    if (originals.length === 1) {
      const record = materialRecords.get(originals[0].name);
      if (record?.sourceName === CYRENE_NECK_SOURCE.material) {
        const neck = await buildCyreneNeckBlend({ mesh, record, modelSha256: modelIdentity.modelSha256 });
        if (neck.enabled) {
          mesh.geometry.setAttribute('avatarNeckBlend', neck.attribute);
          neckBlendDiagnostics = neck.diagnostics;
          neckBlendEnabled = true;
        } else if (neckBlendDiagnostics.status !== 'ready') {
          neckBlendDiagnostics = { status: 'disabled', reason: neck.reason };
        }
      }
      frontlitDetails = await buildFrontlitDetails({ mesh, record, modelSha256: modelIdentity.modelSha256 });
      if (frontlitDetails.enabled) mesh.geometry.setAttribute('avatarFrontlitDetail', frontlitDetails.attribute);
      if (frontlitDetails.kind === 'face') {
        try {
          iris = buildAdultIris({ mesh, modelIdentity, frontlitDetails });
          mesh.geometry.setAttribute('avatarIrisMask', iris.attributes.get(mesh));
        } catch (error) { warnings.push(String(error.message)); }
      }
      if (frontlitDetails.enabled || frontlitDetails.reason !== 'Not an audited detail material') {
        frontlitDetailDiagnostics.push({ material: record?.sourceName, ...(frontlitDetails.diagnostics ?? { status: 'disabled', reason: frontlitDetails.reason }) });
      }
    }
    const meshLipInk = bindSulkyLipInk(mesh, frontlitDetails);
    if (meshLipInk) lipInk = meshLipInk;
    let sleeveMask = { enabled: false };
    if (originals.length === 1 && materialRecords.get(originals[0].name)?.sourceName === CYRENE_SLEEVE_SOURCE.material) {
      sleeveMask = buildCyreneSleeveMask({ mesh, record: materialRecords.get(originals[0].name), modelSha256: modelIdentity.modelSha256 });
      sleeveClothDiagnostics = sleeveMask.enabled ? sleeveMask.diagnostics : { status: 'disabled', reason: sleeveMask.reason };
      if (sleeveMask.enabled) mesh.geometry.setAttribute('avatarSleeveCloth', sleeveMask.attribute);
      else warnings.push(`Sleeve cloth alignment disabled: ${sleeveMask.reason}`);
    }
    if (originals.length === 1 && materialRecords.get(originals[0].name)?.role === 'face') {
      try {
        const earMask = await buildEarBlushMask({ mesh, modelSha256: modelIdentity.modelSha256,
          association: modelIdentity.parserAssociations?.get(mesh), modelJson: modelIdentity.modelJson });
        mesh.geometry.setAttribute('avatarEarBlush', earMask.attribute);
        earBlushDiagnostics = earMask.diagnostics;
        earBlushMeshes.push({ mesh, vertices: earMask.selectedVertices });
      } catch (error) {
        earBlushDiagnostics = { status: 'disabled', reason: String(error.message ?? error) };
        warnings.push(`Independent ear blush disabled: ${earBlushDiagnostics.reason}`);
      }
    }
    const uv = mesh.geometry.getAttribute('uv');
    if (uv) mesh.geometry.setAttribute('avatarUv1', mesh.geometry.getAttribute('uv1') ?? uv);
    const sourceColorAttribute = mesh.geometry.getAttribute('color_1');
    if (sourceColorAttribute) mesh.geometry.setAttribute('avatarSourceColor', sourceColorAttribute);
    else {
      const values = new Float32Array(mesh.geometry.getAttribute('position').count * 4).fill(0.5);
      mesh.geometry.setAttribute('avatarSourceColor', new THREE.BufferAttribute(values, 4));
    }
    for (const [slot, original] of originals.entries()) {
      const record = materialRecords.get(original.name);
      const role = record?.role ?? 'other';
      if (role === 'eyeShadow' || /eyeshadow|face[_-]?mask/i.test(original.name)) {
        custom.push(hidden); fallback.push(hidden); outline.push(hidden);
        skippedPasses.push({ name: original.name, reason: 'Unsupported EyeShadow stencil/multiply or Face_Mask pass, intentionally hidden.' });
        continue;
      }
      if (!record) warnings.push(`No manifest material entry for exact GLB material ${original.name}; using original base-color fallback for this primitive.`);
      const bindings = bindingsOf(record ?? {});
      const maps = Object.fromEntries(await Promise.all(textureNames.map(async (property) => [property, await loadTexture(bindings[property], property)])));
      const sampling = samplingOf(record ?? {});
      if ((sampling.front === 1 || sampling.back === 1) && !mesh.geometry.getAttribute('uv1')) {
        warnings.push(`${original.name}: requested source UV1 is absent; explicit UV0 fallback used.`);
      }
      let mainMap = maps._MainTex ?? original.map ?? null;
      const basic = markInterior(new THREE.MeshBasicMaterial({
        name: `${original.name} / original-base-color fallback`,
        map: mainMap,
        color: mainMap ? 0xffffff : original.color?.clone() ?? 0xffffff,
        side: sampling.dual ? THREE.DoubleSide : original.side,
        transparent: false, opacity: 1, alphaTest: sampling.alphaClip ? sampling.cutoff : 0,
        toneMapped: false,
      }));
      meshLipInk?.attach(basic);
      ownedMaterials.add(basic);
      fallback.push(basic);
      if (!record || !uv) {
        if (drawsBaseSurface(mesh, slot)) {
          materialFallbacks.push({ mesh: mesh.name || '(unnamed mesh)', slot, material: original.name || '(unnamed material)',
            reason: !record ? 'missing-manifest-entry' : 'missing-uv' });
        }
        custom.push(basic); outline.push(hidden); continue;
      }
      const selected = role === 'face' && originals.length === 1 && mesh.isSkinnedMesh ? facialFeatureIndices(mesh.geometry, mesh.skeleton) : null;
      if (selected) {
        const ink = mesh.geometry.getAttribute('avatarFeatureInk');
        for (const index of selected.indices) ink.setX(index, 1);
      }
      const blush = record.blush ?? manifest.blush ?? {};
      const areaAvailable = faceBlushAreaAvailable({ details: frontlitDetails, record,
        binding: bindings._FaceExpression, texture: maps._FaceExpression });
      const sourceColor = blush.sourceColor ?? blush.sourceCheekRGBA ?? blush.color ?? SOURCE_CHEEK_RGBA;
      const rgba = Array.isArray(sourceColor) ? sourceColor : [sourceColor.r ?? sourceColor.R, sourceColor.g ?? sourceColor.G, sourceColor.b ?? sourceColor.B];
      const rampHeight = bindings._DiffuseRampMultiTex?.height ?? bindings._DiffuseRampMultiTex?.dimensions?.[1]
        ?? maps._DiffuseRampMultiTex?.image?.height ?? 2;
      const row = rampHeight <= 2 ? 0.5 : (Math.max(0, Math.min(7, finite(recipe.bodyRampRowFixed, 0))) + 0.5) / 8;
      const uniforms = {
        ...lighting.uniforms,
        uReferenceLighting: { value: 1 },
        uScreenshotReference: { value: cyreneScreenshotRole(record) ? 1 : 0 },
        uFrontlitReference: { value: 0 },
        uFrontlitHeadLight: { value: frontlitHeadLight },
        uFrontlitViewWorld: { value: viewDirection },
        uFrontlitOrnamentKind: { value: frontlitDetails.enabled ? ({ veil: 1, flowers: 2 }[frontlitDetails.kind] ?? 0) : 0 },
        uFaceMap: { value: maps._FaceMap ?? white }, uFaceMapST: { value: sourceST(bindings._FaceMap) },
        uHasFaceMap: { value: maps._FaceMap ? 1 : 0 },
        uSurfacePolish: { value: 0 }, ...polishUniforms,
        uSurfacePolishSleeve: { value: sleeveMask.enabled ? 1 : 0 },
        uSleeveCloth: { value: sleeveMask.enabled ? 1 : 0 },
        uReferenceLightWorld: { value: lighting.referenceLightWorld },
        uReferenceBody: { value: /^Cyrene_00_Mat_Body_[DS]$/.test(record.sourceName ?? '') ? 1 : 0 },
        uMainTex: { value: mainMap ?? white }, uLightMap: { value: maps._LightMap ?? white },
        uWarmRamp: { value: maps._DiffuseRampMultiTex ?? white }, uCoolRamp: { value: maps._DiffuseCoolRampMultiTex ?? white },
        uFaceExpression: { value: maps._FaceExpression ?? white },
        uMainST: { value: sourceST(bindings._MainTex) }, uLightST: { value: sourceST(bindings._LightMap) },
        uExpressionST: { value: sourceST(bindings._FaceExpression) },
        uFrontUv: { value: sampling.front }, uBackUv: { value: sampling.back },
        uAlphaClip: { value: sampling.alphaClip ? 1 : 0 }, uAlphaCutoff: { value: sampling.cutoff },
        uHasLightMap: { value: maps._LightMap ? 1 : 0 }, uHasWarmRamp: { value: maps._DiffuseRampMultiTex ? 1 : 0 },
        uHasCoolRamp: { value: maps._DiffuseCoolRampMultiTex ? 1 : 0 },
        uIsFace: { value: role === 'face' ? 1 : 0 }, uIsHair: { value: role === 'hair' ? 1 : 0 },
        uLightDirectionWorld: { value: lighting.lightWorld }, uFaceLight: { value: srgbColor(recipe.faceLightRgb) },
        uFaceGain: { value: finite(recipe.faceLightGain, 1) }, uThresholdInfluence: { value: finite(recipe.lightMapDiffuseThresholdInfluence, 0.35) },
        uRampScaleOffset: { value: new THREE.Vector2(finite(recipe.rampCoordinateScale, 1.25), finite(recipe.rampCoordinateOffset, -0.32)) },
        uHairBias: { value: finite(recipe.hairRampCoordinateBias, -0.18) }, uCoolMix: { value: finite(recipe.coolRampMix, 0.2) },
        uRampRow: { value: row },
        uBandEdges: { value: new THREE.Vector2(recipe.lightBandCenter - recipe.lightBandSoftness, recipe.lightBandCenter + recipe.lightBandSoftness) },
        uGains: { value: new THREE.Vector2(finite(recipe.shadowGain, 0.76), finite(recipe.lightGain, 0.86)) },
        uBlushColor: { value: linearColor(rgba) },
        uBlushIntensity: { value: finite(blush.intensity ?? blush.sourceCheekIntensity, SOURCE_CHEEK_INTENSITY) },
        uBlushWeight: { value: blushWeight }, uHasExpression: { value: maps._FaceExpression ? 1 : 0 },
        uEarBlushWeight: { value: earBlushWeight }, uEarBlushIntensity: { value: .65 }, // Web base gain, not native.
        uStrongBlushColor: { value: linearColor(BLUSH_STYLE.strongColorLinear) },
        uFaceBlushGain: { value: 1 }, uFaceBlushTone: { value: 0 }, uFaceBlushLinearFade: { value: 0 },
        uFaceBlushArea: { value: Number(areaAvailable) }, uFaceBlushAreaScale: { value: new THREE.Vector2(...FACE_BLUSH_AREA.scale) },
        uEarBlushGain: { value: 1 }, uEarBlushTone: { value: 0 },
        uBlushMaxOpacity: { value: BLUSH_STYLE.maxOpacity },
        uEmissionPass: { value: 0 }, uSurfaceDiffusionPass: { value: 0 }, uFeatureOverlay: { value: 0 }, uFeatureOpacity: { value: 1 },
        // Primitive verified to contain only the head's white leaves/stems. A new
        // Web gain of 3 maps native bloom reference .35 into the local blur pass.
        uLaurelEmission: { value: record.sourceName === 'Cyrene_00_Mat_Deco_D'
          ? sourceFloat(record, '_mBloomIntensity2', 0) * 3 : 0 },
      };
      const material = markInterior(new THREE.ShaderMaterial({
        name: `${original.name} / town source-map approximation`, uniforms,
        defines: { ...(neckBlendEnabled ? { CYRENE_NECK_BLEND: 1 } : {}), ...(iris ? { CYRENE_IRIS: 1 } : {}) },
        vertexShader: toonVertex, fragmentShader: toonFragment,
        side: sampling.dual ? THREE.DoubleSide : original.side,
        transparent: false, depthWrite: true, toneMapped: false, alphaToCoverage: false,
      }), role);
      if (iris) {
        material.uniforms.uDarkEyesWeight = { value: darkEyesWeight };
        material.uniforms.uBrightEyesWeight = { value: brightEyesWeight };
        material.uniforms.uIrisAtlas = { value: iris.atlas };
        irisReady = true;
      }
      material.userData.screenshotReferenceRole = cyreneScreenshotRole(record);
      material.userData.sleeveClothAvailable = sleeveMask.enabled;
      meshLipInk?.attach(material, true); // toonVertex already declares avatarFrontlitDetail
      ownedMaterials.add(material); customMaterials.push(material); custom.push(material);
      diagnostics.push({ name: original.name, role, sourcePathID: record.sourcePathID ?? null,
        mainTexture: Boolean(mainMap), lightMap: Boolean(maps._LightMap), warmRamp: Boolean(maps._DiffuseRampMultiTex),
        coolRamp: Boolean(maps._DiffuseCoolRampMultiTex), sourceRBlush: role === 'face' && Boolean(maps._FaceExpression),
        frontUv: sampling.front, backUv: sampling.back, alphaClip: sampling.alphaClip, cutoff: sampling.alphaClip ? sampling.cutoff : null,
        rampRow: row, laurelEmission: uniforms.uLaurelEmission.value, screenshotReferenceRole: material.userData.screenshotReferenceRole,
        sleeveCloth: sleeveMask.enabled,
        colorSpaces: Object.fromEntries(textureNames.filter((name) => maps[name]).map((name) => [name, maps[name].colorSpace || 'linear/data'])),
      });
      if (hasStencil && selected) {
        featureDiagnostics.push({ name: original.name, browTriangles: selected.browTriangles, lashTriangles: selected.lashTriangles });
        if (selected.indices.length) {
          const geometry = mesh.geometry.clone();
          geometry.setIndex(selected.indices); geometry.clearGroups();
          ownedGeometries.add(geometry);
          const overlay = new THREE.ShaderMaterial({
            name: `${original.name} / eyebrows-lashes through hair APPROX`,
            uniforms: { ...Object.fromEntries(Object.entries(uniforms).map(([name, uniform]) => [name, { value: uniform.value }])), ...lighting.uniforms },
            vertexShader: toonVertex, fragmentShader: toonFragment,
            side: THREE.DoubleSide, forceSinglePass: true, transparent: true,
            depthWrite: false, depthTest: false, toneMapped: false,
            stencilWrite: true, stencilRef: 3, stencilFunc: THREE.EqualStencilFunc, stencilWriteMask: 0,
            stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
          });
          overlay.uniforms.uFeatureOverlay.value = 1;
          overlay.userData.screenshotReferenceRole = material.userData.screenshotReferenceRole;
          overlay.uniforms.uFeatureOpacity.value = 0;
          ownedMaterials.add(overlay);
          const feature = sharedSkinnedMesh(mesh, geometry, overlay, `APPROX_HAIR_FEATURES__${mesh.name}`);
          feature.renderOrder = 30;
          features.push(feature);
        }
      }
      if (hasStencil && ['body', 'hair', 'face'].includes(role) && !sampling.alphaClip && !/effect|deco/i.test(original.name)) {
        const colors = record.colors ?? {};
        const sourceOutline = role === 'face' ? colors._OutlineColor
          : role === 'hair' ? colors._OutlineColor0 : colors._OutlineColor1;
        const style = outlineStyle(role, record);
        const outlineMat = new THREE.ShaderMaterial({
          name: `${original.name} / source-colored normal-hull outline APPROX`,
          vertexShader: outlineVertex, fragmentShader: outlineFragment,
          uniforms: { uResolution: { value: new THREE.Vector2(1, 1) }, uWidthPixels: { value: style.widthCssPixels },
            uFrontlitInk: { value: 0 }, uFrontlitInkColor: { value: new THREE.Color(CYRENE_FRONTLIT_LOOK.outline[role]) },
            uVertexWidthMask: { value: style.useVertexWidthMask ? 1 : 0 },
            uFacingLimit: { value: style.facingLimit }, uOutlineGain: { value: style.linearColorGain },
            uOutlineColor: { value: srgbColor(sourceOutline ?? (role === 'hair' ? recipe.outlineFallbackHairSrgb : recipe.outlineFallbackBodySrgb)) },
            uOutlineTex: { value: maps._OutlineColorTex ?? white }, uOutlineST: { value: sourceST(bindings._OutlineColorTex) },
            uOutlineMix: { value: maps._OutlineColorTex ? sourceFloat(record, '_OutlineBlendWeight', 0) : 0 } },
          side: THREE.BackSide, depthWrite: false, depthTest: true, toneMapped: false,
          stencilWrite: true, stencilRef: role === 'hair' ? 3 : role === 'face' ? 5 : 1,
          stencilFunc: THREE.NotEqualStencilFunc,
          stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
        });
        meshLipInk?.attach(outlineMat);
        outlineMat.userData.outlineStyle = { role, ...style };
        outlineMat.userData.frontlitInkEligible = Boolean(cyreneScreenshotRole(record));
        ownedMaterials.add(outlineMat); outlineMaterials.push(outlineMat); outline.push(outlineMat);
        if (originals.length === 1 && (role === 'body' || (role === 'hair' && hairOutlineSource.status === 'verified'
          && mesh.geometry.getAttribute('avatarOutlineDirection')))) {
          const occlusionMaterial = createOcclusionOutlineMaterial(outlineMat, role);
          ownedMaterials.add(occlusionMaterial);
          const contour = sharedSkinnedMesh(mesh, mesh.geometry, occlusionMaterial, `OCCLUSION_CONTOUR__${mesh.name}`);
          contour.renderOrder = 12;
          occlusionOutlines.push(contour);
        }
        if (role === 'hair' && hairOutlineSource.status === 'verified'
          && mesh.geometry.getAttribute('avatarOutlineDirection') && originals.length === 1) {
          const detailMaterial = createHairDetailMaterial(outlineMat, hairDetailTuning);
          ownedMaterials.add(detailMaterial);
          const detail = sharedSkinnedMesh(mesh, mesh.geometry, detailMaterial, `NATIVE_DIRECTION_HAIR_DETAILS__${mesh.name}`);
          // Native outline state supports LEqual + depth writes. Run after all
          // exterior hulls, before the transparent face-feature overlay.
          detail.renderOrder = 12;
          detail.userData.avatarHairDetail = true;
          hairDetails.push(detail);
          try {
            const repair = await buildHairSidewallRepair({ geometry: mesh.geometry, source: hairOutlineSource });
            ownedGeometries.add(repair.geometry);
            const repairMaterial = createHairSidewallRepairMaterial(outlineMat);
            ownedMaterials.add(repairMaterial);
            const repaired = sharedSkinnedMesh(mesh, repair.geometry, repairMaterial, `EAR_FRONT_SIDEWALL_REPAIR__${mesh.name}`);
            repaired.renderOrder = 12;
            repaired.userData.sidewallVertexIndices = [...new Set(repair.geometry.index.array)];
            sidewallRepairs.push(repaired);
            sidewallRepairDiagnostics = repair.diagnostics;
          } catch (error) {
            sidewallRepairDiagnostics = { status: 'disabled', reason: String(error.message ?? error) };
            warnings.push(`Ear-front sidewall repair disabled: ${sidewallRepairDiagnostics.reason}`);
          }
        }
      } else outline.push(hidden);
    }
    mesh.material = Array.isArray(mesh.material) ? custom : custom[0];
    assignments.push({ mesh, custom: mesh.material, fallback: Array.isArray(mesh.material) ? fallback : fallback[0] });
    mesh.renderOrder = 0;
    if (outline.some((material) => material !== hidden)) {
      const outlineMaterial = Array.isArray(mesh.material) ? outline : outline[0];
      const shell = sharedSkinnedMesh(mesh, mesh.geometry, outlineMaterial, `APPROX_SILHOUETTE__${mesh.name}`);
      shell.renderOrder = 10;
      shell.userData.avatarOutline = true;
      outlines.push(shell);
    }
    onProgress({ stage: 'materials', loaded: ++completed, total: sourceMeshes.length, message: 'Restoring original texture sampling and approximate town toon shading…' });
  }

  function updateBlushUniforms() {
    const face = enabledFeatures.faceBlush ? blushWeight : 0;
    const ears = enabledFeatures.earBlush ? earBlushWeight : 0;
    const faceStyle = blushStyleResponse(face, 'face', enabledFeatures.blushEnhancement);
    const earStyle = blushStyleResponse(ears, 'ears', enabledFeatures.blushEnhancement);
    for (const material of [...customMaterials, ...features.map(feature => feature.material)]) {
      material.uniforms.uBlushWeight.value = face;
      material.uniforms.uEarBlushWeight.value = ears;
      material.uniforms.uFaceBlushGain.value = faceStyle.gain;
      material.uniforms.uFaceBlushTone.value = faceStyle.tone;
      material.uniforms.uFaceBlushLinearFade.value = enabledFeatures.blushEnhancement ? 1 : 0;
      material.uniforms.uEarBlushGain.value = earStyle.gain;
      material.uniforms.uEarBlushTone.value = earStyle.tone;
      material.uniforms.uBlushMaxOpacity.value = faceStyle.maxOpacity;
    }
  }

  const frontlitActive = () => !disposed && !fallbackReason && enabledFeatures.frontlitReference
    && enabledFeatures.referenceLighting && enabledFeatures.screenshotReference;
  const polishSupported = customMaterials.some(material => ['hair', 'body'].includes(material.userData.screenshotReferenceRole) || material.userData.sleeveClothAvailable);
  const polishActive = () => polishSupported && !disposed && !fallbackReason && surfacePolishMatchesRecipe(polishProfile, enabledFeatures);
  const getSurfacePolishState = () => ({ ...(surfacePolishProfile(polishProfile) ?? {}), profile: polishProfile,
    available: Boolean(polishSupported && !disposed && !fallbackReason), enabled: Boolean(polishActive()), policy: SURFACE_POLISH_POLICY });
  function updateSurfacePolish() {
    const profile = surfacePolishProfile(polishProfile);
    if (profile) {
      polishUniforms.uSurfacePolishKnee.value = profile.highlightKnee;
      polishUniforms.uSurfacePolishThreshold.value.fromArray(profile.threshold);
      polishUniforms.uSurfacePolishLitOnly.value = profile.litOnly ? 1 : 0;
    }
    for (const material of customMaterials) {
      const role = material.userData.screenshotReferenceRole;
      material.uniforms.uSurfacePolish.value = polishActive() && (role === 'hair' || role === 'body' || material.userData.sleeveClothAvailable) ? 1 : 0;
    }
  }
  const getSurfaceDiffusionState = () => polishActive()
    ? { ...surfacePolishProfile(polishProfile).diffusion, enabled: Boolean(enabledFeatures.emission && surfacePolishProfile(polishProfile).diffusion.strength > 0),
      tintLinear: normalizedLightTint(lighting.uniforms.uLightingColor.value.toArray()), policy: SURFACE_POLISH_POLICY }
    : { ...FRONTLIT_DIFFUSION, enabled: Boolean(frontlitActive() && enabledFeatures.emission) };
  const getMaterialFallbacks = () => materialFallbacks.map(row => ({ ...row }));
  const lightingAvailable = () => !disposed && !fallbackReason && customMaterials.length > 0;
  const getLightingState = () => lighting.getState({ available: lightingAvailable(),
    reason: lightingAvailable() ? null : '角色增强材质不可用，光照调节已停用。' });
  return {
    get isFallback() { return Boolean(fallbackReason); },
    get sulkyLipInkAvailable() { return Boolean(lipInk); },
    setLipInkWeight(weight, deltaY) { lipInkWeight = weight; lipInkDeltaY = deltaY; },
    getSurfaceDiffusionState,
    setSurfacePolish(id) {
      if (disposed || fallbackReason || !validSurfacePolish(id) || (id !== 'off' && !polishSupported)) return false;
      polishProfile = id; updateSurfacePolish(); return true;
    },
    getLightingState,
    setLighting: patch => lightingAvailable() && lighting.set(patch),
    resetLighting: () => lightingAvailable() && lighting.reset(),
    setFeatures(value) {
      Object.assign(enabledFeatures, value);
      lighting.setReference(enabledFeatures.referenceLighting);
      for (const material of [...customMaterials, ...features.map(feature => feature.material)]) {
        material.uniforms.uReferenceLighting.value = enabledFeatures.referenceLighting ? 1 : 0;
        material.uniforms.uScreenshotReference.value = enabledFeatures.screenshotReference && material.userData.screenshotReferenceRole ? 1 : 0;
        material.uniforms.uSleeveCloth.value = enabledFeatures.screenshotReference && material.userData.sleeveClothAvailable ? 1 : 0;
        material.uniforms.uFrontlitReference.value = enabledFeatures.frontlitReference && enabledFeatures.referenceLighting && enabledFeatures.screenshotReference
          && (material.userData.screenshotReferenceRole || material.userData.sleeveClothAvailable) ? 1 : 0;
      }
      for (const material of outlineMaterials) {
        material.uniforms.uFrontlitInk.value = frontlitActive() && material.userData.frontlitInkEligible ? 1 : 0;
      }
      for (const material of customMaterials) {
        material.userData.laurelEmission ??= material.uniforms.uLaurelEmission.value;
        material.uniforms.uLaurelEmission.value = enabledFeatures.emission ? material.userData.laurelEmission : 0;
      }
      updateSurfacePolish();
      updateBlushUniforms();
      onRenderPass(renderPass, enabledFeatures.emission);
    },
    setHairDetailTuning(value) {
      if (!validHairDetailTuning(value) || hairDetails.length === 0) return false;
      Object.assign(hairDetailTuning, value);
      for (const mesh of hairDetails) {
        mesh.material.uniforms.uWidthPixels.value = hairDetailTuning.widthCssPixels * pixelRatio;
        mesh.material.uniforms.uDepthBiasWorld.value = hairDetailTuning.depthBiasWorld;
      }
      return true;
    },
    get darkEyesAvailable() { return irisReady && !disposed && !fallbackReason; },
    setDarkEyesWeights(left, right) { darkEyesWeight.set(left, right); },
    setBrightEyesWeights(left, right) { brightEyesWeight.set(left, right); },
    setRenderPass(pass) {
      renderPass = pass;
      const emission = pass === 'emission', auxiliary = emission || pass === 'diffusion';
      for (const material of customMaterials) {
        material.uniforms.uEmissionPass.value = emission ? 1 : 0;
        material.uniforms.uSurfaceDiffusionPass.value = pass === 'diffusion' ? 1 : 0;
      }
      for (const mesh of outlines) mesh.visible = !auxiliary && !fallbackReason && enabledFeatures.outlines;
      for (const mesh of features) mesh.visible = !auxiliary && !fallbackReason && enabledFeatures.hairBlend;
      for (const mesh of occlusionOutlines) mesh.visible = !auxiliary && !fallbackReason && enabledFeatures.outlines && enabledFeatures.occlusionOutlines
        && mesh.material.userData.occlusionOutlineStyle.widthCssPixels > 0;
      for (const mesh of sidewallRepairs) mesh.visible = !auxiliary && !fallbackReason && enabledFeatures.outlines && enabledFeatures.occlusionOutlines
        && enabledFeatures.sidewallRepair && mesh.material.userData.occlusionOutlineStyle.widthCssPixels > 0;
      for (const mesh of hairDetails) mesh.visible = !auxiliary && !fallbackReason && enabledFeatures.outlines && enabledFeatures.hairDetails && hairDetailTuning.widthCssPixels > 0;
      onRenderPass(pass, enabledFeatures.emission);
    },
    updateCamera(camera) {
      lipInk?.update(lipInkWeight, lipInkDeltaY); // the actor's latest world matrices are now available
      camera.updateMatrixWorld(true);
      lastCamera = camera;
      if (!head) return;
      head.getWorldPosition(headPosition);
      headForward.copy(headFrontLocal).transformDirection(head.matrixWorld);
      headRight.copy(headRightLocal).transformDirection(head.matrixWorld);
      headUp.crossVectors(headForward, headRight).normalize();
      const light = lighting.referenceLightWorld;
      frontlitHeadLight.set(light.dot(headRight), light.dot(headUp), light.dot(headForward));
      if (camera.isOrthographicCamera) camera.getWorldDirection(viewDirection).negate();
      else camera.getWorldPosition(viewDirection).sub(headPosition).normalize();
      // Original _HairBlendOffset is retained as evidence, not guessed to be an
      // angle. The .45..85 cosine fade is an explicit Web safety policy.
      featureFacing = THREE.MathUtils.smoothstep(headForward.dot(viewDirection), .45, .85);
      for (const feature of features) {
        feature.material.uniforms.uFeatureOpacity.value = featureTransmission * featureFacing;
        feature.material.uniforms.uBlushWeight.value = enabledFeatures.faceBlush ? blushWeight : 0;
      }
    },
    setBlushWeights(face, ears) {
      blushWeight = Math.max(0, Math.min(1, Number(face) || 0));
      earBlushWeight = Math.max(0, Math.min(1, Number(ears) || 0));
      updateBlushUniforms();
    },
    setViewport(width, height, ratio = 1) {
      pixelRatio = ratio;
      for (const material of outlineMaterials) {
        material.uniforms.uResolution.value.set(Math.max(1, width), Math.max(1, height));
        material.uniforms.uWidthPixels.value = material.userData.outlineStyle.widthCssPixels * pixelRatio;
      }
      for (const mesh of [...occlusionOutlines, ...sidewallRepairs]) {
        mesh.material.uniforms.uResolution.value.set(Math.max(1, width), Math.max(1, height));
        mesh.material.uniforms.uWidthPixels.value = mesh.material.userData.occlusionOutlineStyle.widthCssPixels * pixelRatio;
      }
      for (const mesh of hairDetails) {
        mesh.material.uniforms.uResolution.value.set(Math.max(1, width), Math.max(1, height));
        mesh.material.uniforms.uWidthPixels.value = hairDetailTuning.widthCssPixels * pixelRatio;
      }
    },
    setQuality(value) {
      quality = value;
      for (const texture of ownedTextures) {
        const anisotropy = textureSamplingPolicy(texture.userData.avatarProperty ?? '', renderer.capabilities.getMaxAnisotropy(), quality).anisotropy;
        if (texture.anisotropy !== anisotropy) { texture.anisotropy = anisotropy; texture.needsUpdate = true; }
      }
      for (const material of outlineMaterials) material.uniforms.uWidthPixels.value = material.userData.outlineStyle.widthCssPixels * pixelRatio;
    },
    useFallback(reason) {
      if (fallbackReason) return;
      fallbackReason = String(reason || 'Custom shader compilation failed');
      onFallback?.(fallbackReason);
      for (const assignment of assignments) assignment.mesh.material = assignment.fallback;
      for (const mesh of [...outlines, ...features, ...hairDetails, ...occlusionOutlines, ...sidewallRepairs]) mesh.visible = false;
      warnings.push(`CUSTOM TOON FAILED — explicit original-base-color fallback: ${fallbackReason}. Source-R blush unavailable in this emergency material mode.`);
    },
    getViewState() {
      return { shaderFallback: Boolean(fallbackReason), shaderFallbackReason: fallbackReason, materialFallbacks: getMaterialFallbacks(),
        independentBlushAvailable: !fallbackReason && earBlushMeshes.length > 0 && customMaterials.some(m => m.uniforms.uIsFace.value > 0 && m.uniforms.uHasExpression.value > 0),
        renderFeatures: { ...enabledFeatures }, lighting: getLightingState(), surfacePolish: getSurfacePolishState(),
        earBlush: { enabled: !fallbackReason && earBlushMeshes.length > 0, status: earBlushDiagnostics.status, reason: earBlushDiagnostics.reason ?? null },
        materialBlushEffective: fallbackReason ? 0 : Math.max(0, ...customMaterials.filter(m => m.uniforms.uIsFace.value > 0).map(m => m.uniforms.uBlushWeight.value * m.uniforms.uHasExpression.value)),
        materialEarBlushEffective: fallbackReason || !enabledFeatures.earBlush || earBlushMeshes.length === 0 ? 0 : earBlushWeight };
    },
    getEmissionState() { return { enabled: !disposed && !fallbackReason && enabledFeatures.emission && customMaterials.some(m => m.uniforms.uLaurelEmission.value > 0) }; },
    getDebugState() {
      let sidewallRepairProjection = null, earBlushProjection = null;
      if (lastCamera) {
        for (const mesh of sidewallRepairs) {
          const bounds = projectVertices(mesh, mesh.userData.sidewallVertexIndices);
          if ([bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].every(Number.isFinite))
            sidewallRepairProjection = { ...bounds, maxWidthCssPixels: mesh.material.userData.occlusionOutlineStyle.widthCssPixels * 1.6 };
        }
        for (const { mesh, vertices } of earBlushMeshes) {
          const bounds = projectVertices(mesh, vertices);
          if (Number.isFinite(bounds.minX)) earBlushProjection = bounds;
        }
      }
      return {
        materialMode: fallbackReason ? 'original-base-color-fallback' : 'source-texture-town-toon-approximation',
        shaderFallback: Boolean(fallbackReason), shaderFallbackReason: fallbackReason, materialFallbacks: getMaterialFallbacks(),
        independentBlushAvailable: !fallbackReason && earBlushMeshes.length > 0 && customMaterials.some(material => material.uniforms.uIsFace.value > 0 && material.uniforms.uHasExpression.value > 0),
        materialEarBlushEffective: fallbackReason || !enabledFeatures.earBlush || earBlushMeshes.length === 0 ? 0 : earBlushWeight,
        earBlush: { ...earBlushDiagnostics, enabled: !fallbackReason && earBlushMeshes.length > 0,
          intensity: .65, projectedBounds: earBlushProjection,
          policy: 'Hash-bound raw-index ear skin islands; Web root-to-tip ramp and 0.65 base gain, with progressive saturation/gain above 20%; no original ear shader claimed' },
        blushStyle: { ...BLUSH_STYLE, strongColorLinear: [...BLUSH_STYLE.strongColorLinear],
          enabled: enabledFeatures.blushEnhancement && !fallbackReason,
          face: blushStyleResponse(enabledFeatures.faceBlush ? blushWeight : 0, 'face', enabledFeatures.blushEnhancement),
          ears: blushStyleResponse(enabledFeatures.earBlush ? earBlushWeight : 0, 'ears', enabledFeatures.blushEnhancement),
          provenance: 'Web-authored visibility calibration; original mask, source color and source intensity remain intact' },
        blushArea: { id: FACE_BLUSH_AREA.id, scale: [...FACE_BLUSH_AREA.scale], softCap: FACE_BLUSH_AREA.softCap,
          available: customMaterials.some(m => m.uniforms.uFaceBlushArea.value > .5),
          enabled: !fallbackReason && enabledFeatures.faceBlush && enabledFeatures.blushEnhancement
            && customMaterials.some(m => m.uniforms.uFaceBlushArea.value > .5),
          policy: 'Selected C soft halo only; verified adult skin and declared source texture/ST/dimensions. No original PNG edits. High-valued source detail, ears, nose center, upper eyes and legacy debug path excluded.' },
        materialBlushEffective: fallbackReason ? 0 : Math.max(0, ...customMaterials
          .filter((material) => material.uniforms.uIsFace.value > 0)
          .map((material) => material.uniforms.uBlushWeight.value * material.uniforms.uHasExpression.value)),
        materialBlushUniforms: customMaterials.filter((material) => material.uniforms.uIsFace.value > 0).map((material) => ({
          name: material.name, active: !fallbackReason, sourceRTexturePresent: Boolean(material.uniforms.uHasExpression.value),
          activation: material.uniforms.uBlushWeight.value, sourceIntensity: material.uniforms.uBlushIntensity.value,
          sourceColorLinear: material.uniforms.uBlushColor.value.toArray(),
          faceGain: material.uniforms.uFaceBlushGain.value, faceTone: material.uniforms.uFaceBlushTone.value,
          faceLinearFade: material.uniforms.uFaceBlushLinearFade.value > .5,
          faceAreaAvailable: material.uniforms.uFaceBlushArea.value > .5, faceAreaScale: material.uniforms.uFaceBlushAreaScale.value.toArray(),
          earGain: material.uniforms.uEarBlushGain.value, earTone: material.uniforms.uEarBlushTone.value,
          strongColorLinear: material.uniforms.uStrongBlushColor.value.toArray(),
          maximumBlendOpacity: material.uniforms.uBlushMaxOpacity.value,
        })),
        originalGameShaderRecovered: false,
        blushPolicy: 'Face: source R/detail plus selected C capped soft halo on verified skin, faded after clamping by manual weight. Zero, full-strength color and the uniform response curve are preserved; coverage is wider. Ears unchanged. No alpha/depth/emission changes; both manual channels obey prayer suppression.',
        outlinePolicy: 'v05 exterior normal hulls + v06 verified native-direction Hair-on-Hair + v07 depth-tested Body-on-Body/Hair-on-skin and hash-bound ear-sidewall width repair; Web approximation',
        outlineStyles: outlineMaterials.map((material) => ({ name: material.name, ...material.userData.outlineStyle,
          widthDrawingPixels: material.uniforms.uWidthPixels.value })),
        renderFeatures: { ...enabledFeatures },
        occlusionOutline: { enabled: enabledFeatures.outlines && enabledFeatures.occlusionOutlines && !fallbackReason
          && occlusionOutlines.some((mesh) => mesh.material.userData.occlusionOutlineStyle.widthCssPixels > 0),
          meshCount: occlusionOutlines.length + sidewallRepairs.length, depthTest: 'LEqual', depthWrite: true,
          styles: [...occlusionOutlines, ...sidewallRepairs].map((mesh) => ({ ...mesh.material.userData.occlusionOutlineStyle,
            widthDrawingPixels: mesh.material.uniforms.uWidthPixels.value })),
          sidewallRepair: { enabled: enabledFeatures.outlines && enabledFeatures.occlusionOutlines && enabledFeatures.sidewallRepair && !fallbackReason
              && sidewallRepairs.some((mesh) => mesh.material.userData.occlusionOutlineStyle.widthCssPixels > 0),
            meshCount: sidewallRepairs.length, diagnostics: sidewallRepairDiagnostics,
            projectedBounds: sidewallRepairProjection,
            styles: sidewallRepairs.map((mesh) => ({ ...mesh.material.userData.occlusionOutlineStyle,
              widthDrawingPixels: mesh.material.uniforms.uWidthPixels.value })) },
          policy: 'Depth-tested Hair-on-skin and Body-on-Body contours exclude background and preserve stencil; only the hash-bound 22-triangle ear-sidewall repair may extend local silhouette coverage',
          originalShaderRecovered: false },
        hairDetail: { enabled: enabledFeatures.outlines && enabledFeatures.hairDetails && hairDetailTuning.widthCssPixels > 0 && hairDetails.length > 0 && !fallbackReason,
          source: hairOutlineSource, tuning: { ...hairDetailTuning }, widthDrawingPixels: hairDetailTuning.widthCssPixels * pixelRatio,
          meshCount: hairDetails.length, depthTest: 'LEqual', depthWrite: true, stencil: 'Equal visible Hair (3), write mask 0',
          policy: 'Native tangent XYZ with shared skin; projected XY magnitude and view-depth bias are Web policy; exterior shell unchanged',
          originalShaderRecovered: false },
        hairBlend: { enabled: enabledFeatures.hairBlend && hasStencil && features.length > 0 && !fallbackReason, sourceWeight: 1 - featureTransmission,
          sourceOffsetNotApplied: sourceFloat(hairRecord, '_HairBlendOffset'), opacity: featureTransmission * featureFacing,
          policy: 'Only audited eyebrow/upper-lash islands through final visible hair stencil; no iris or skin; front-view fade is Web policy',
          geometry: featureDiagnostics },
        emissionPolicy: 'Only audited Deco_D white laurel; LightMap.A material-ID window 64..128, source bloom .35 × new Web gain 3; no clothing luminance bloom',
        renderPass,
        textureSampling: [...ownedTextures].filter((texture) => texture.userData.avatarProperty).map((texture) => ({
          name: texture.name, property: texture.userData.avatarProperty, policy: texture.userData.samplingPolicy,
          sourceFilterMode: texture.userData.sourceFilterMode, mipmaps: texture.generateMipmaps,
          minFilter: texture.minFilter, anisotropy: texture.anisotropy, width: texture.image.width, height: texture.image.height,
        })),
        lighting: getLightingState(),
        lightingRecipe: 'town_toon_recipe_v03_fixed_row (body row 0); original specular/glint/SDF not reconstructed',
        referenceLighting: { ...REFERENCE_LOOK, enabled: enabledFeatures.referenceLighting && !fallbackReason },
        screenshotReference: { ...CYRENE_SCREENSHOT_LOOK, enabled: enabledFeatures.referenceLighting && enabledFeatures.screenshotReference && !enabledFeatures.frontlitReference && !fallbackReason },
        frontlitReference: { ...CYRENE_FRONTLIT_LOOK, enabled: frontlitActive(), details: frontlitDetailDiagnostics.map(row => ({ ...row })) },
        surfaceDiffusion: getSurfaceDiffusionState(),
        surfacePolish: getSurfacePolishState(),
        neckBlend: { ...neckBlendDiagnostics, enabled: neckBlendDiagnostics.status === 'ready' && !fallbackReason && !disposed },
        sleeveCloth: { ...sleeveClothDiagnostics, enabled: sleeveClothDiagnostics.status === 'ready' && enabledFeatures.referenceLighting && enabledFeatures.screenshotReference && !fallbackReason },
        sourceSampling: 'Original PNG bytes/ST/UV preserved; sRGB colors and linear masks; spatial mips/trilinear are Web anti-alias policy, ramps remain unmipped',
        materials: diagnostics, skippedPasses: [...skippedPasses], materialWarnings: [...warnings],
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const mesh of [...outlines, ...features, ...hairDetails, ...occlusionOutlines, ...sidewallRepairs]) mesh.removeFromParent();
      for (const geometry of ownedGeometries) geometry.dispose();
      for (const material of ownedMaterials) material.dispose();
      for (const texture of ownedTextures) texture.dispose();
    },
  };
}
