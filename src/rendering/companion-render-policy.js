import * as THREE from 'three';
import { TOWN_RECIPE, TOWN_LIGHT_DIRECTION_GLTF } from './character-lighting.js';

// Disjoint actor/part tags. All companion tags have low two bits zero so the
// adult Hair contour's (stencil & 3) == 1 test can never identify a companion.
export const COMPANION_STENCIL = Object.freeze({
  'mini-cyrene': Object.freeze({ actor: 0x40, other: 0x40, body: 0x44, hair: 0x48, face: 0x4c }),
  mem: Object.freeze({ actor: 0x80, other: 0x80, body: 0x84, hair: 0x88, face: 0x8c }),
});
export const COMPANION_RENDER_DEFAULTS = Object.freeze({ toon: true, rim: true, outlines: true, innerContours: true, hairBlend: true, emission: true, referenceLighting: true, screenshotReference: true, frontlitReference: false });
export const COMPANION_RENDER_LABELS = Object.freeze({ toon: '柔和明暗', rim: '边缘高亮', outlines: '轮廓描边', innerContours: '轮廓细节', hairBlend: '眉睫透发', emission: '局部辉光' });

// Palette requests cannot make original-color mode look like an active effect.
export const companionRenderEnabled = features => Object.keys(COMPANION_RENDER_LABELS).some(key => features?.[key] === true);

export function validCompanionFeatures(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch) || ![Object.prototype, null].includes(Object.getPrototypeOf(patch))) return false;
  const entries = Object.entries(Object.getOwnPropertyDescriptors(patch));
  return entries.length > 0 && entries.every(([key, descriptor]) => Object.hasOwn(COMPANION_RENDER_DEFAULTS, key) && Object.hasOwn(descriptor, 'value') && typeof descriptor.value === 'boolean');
}

export function companionSurfaceTag(id, role) {
  const tags = COMPANION_STENCIL[id];
  if (!tags) throw new Error('Unknown companion render identity');
  return role === 'hair' ? tags.hair : ['face', 'eye', 'feature'].includes(role) ? tags.face : role === 'body' ? tags.body : tags.other;
}
export function companionStencilState(tag) {
  return { stencilWrite: true, stencilRef: tag, stencilFunc: THREE.AlwaysStencilFunc,
    stencilFuncMask: 255, stencilWriteMask: 255, stencilFail: THREE.KeepStencilOp,
    stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.ReplaceStencilOp };
}

/** Deliberately Web-calibrated, source material edge flags/size remain separate. */
export function companionOutlineStyle(id, source) {
  const role = source.role;
  const supported = ['hair', 'face', 'body'].includes(role);
  const width = { hair: 1.65, face: 1.10, body: id === 'mem' ? 1.35 : 1.50 }[role] ?? 0;
  const widthScale = THREE.MathUtils.clamp(source.edgeSize / .618, 0, 2);
  return { enabled: supported && source.edgeEnabled && source.edgeSize > 0,
    widthCssPixels: width * widthScale,
    innerWidthCssPixels: role === 'hair' ? .85 : role === 'body' ? .75 : 0,
    // A thinner, face-only contour closes the gap between exterior and
    // Hair-on-Hair shells. No extra stroke on the background or other actors.
    faceBoundaryWidthCssPixels: id === 'mini-cyrene' && role === 'hair' ? 1.10 * widthScale : 0,
    facingLimit: role === 'hair' ? .995 : .985,
    // Source black ink is softened by original base texel hue, not recolored PNGs.
    inkSrgb: source.edgeColor?.slice(0, 3) ?? [0, 0, 0],
    direction: 'skinned PMX NORMAL; no recovered native tangent directions',
    widthSource: 'exact PMX vertex edgeScale × material edgeSize × Web CSS-pixel calibration' };
}

export const COMPANION_LIGHTING = Object.freeze({
  lightDirectionWorld: TOWN_LIGHT_DIRECTION_GLTF,
  shadowGain: TOWN_RECIPE.shadowGain, litGain: TOWN_RECIPE.lightGain,
  rampCoordinateScale: TOWN_RECIPE.rampCoordinateScale, rampCoordinateOffset: TOWN_RECIPE.rampCoordinateOffset,
  hairRampCoordinateBias: TOWN_RECIPE.hairRampCoordinateBias,
  bandEdges: Object.freeze([TOWN_RECIPE.lightBandCenter - TOWN_RECIPE.lightBandSoftness, TOWN_RECIPE.lightBandCenter + TOWN_RECIPE.lightBandSoftness]),
  faceLightSrgb: Object.freeze([...TOWN_RECIPE.faceLightRgb]), faceGain: TOWN_RECIPE.faceLightGain,
  rimColorSrgb: Object.freeze([.83, .72, 1.0]),
  rimStrength: .12, rimEdges: Object.freeze([.70, .97]),
  featureOpacity: .18,
  policy: 'Shared Cyrene town light direction, gains, band and warm face; source-colored headroom-limited rim; no borrowed adult maps; Web approximation, not the original game shader',
});
