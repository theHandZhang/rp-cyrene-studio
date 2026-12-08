import { CYRENE_SCREENSHOT_LOOK, cyreneScreenshotGLSL } from './cyrene-screenshot-look.js';
import { COMPANION_RENDER_SOURCES } from '../resources/companion-render-source.js';

// Material names/roles are from the independently SHA-verified PMX sidecars.
// Do not infer skin from Mem's pink fur, or tint metal/eyes/feature primitives.
const roles = Object.freeze({ hair: 1, skin: 2, face: 3, cloth: 4, fur: 5, surface: 6 });
const mini = Object.freeze({
  '髪': 'hair', '髪+': 'hair', '颜': 'face', '肌': 'skin',
  // Paired skin/garment layers use the same source-color skin heuristic as the
  // adult, not a whole-material peach tint or an unchanged legacy skin patch.
  ...Object.fromEntries(['肌衣2', '肌衣3', '肌2+', '肌3+'].map(name => [name, 'surface'])),
  ...Object.fromEntries(['衣1', '衣2', '衣2+', '裤子', '鞋',
    '後結', '後結+', '內裙', '內裙+', '肩領', '肩領+', '後結飾', '外套飾', '袖口飾', '袖口飾+'].map(name => [name, 'cloth'])),
});
const mem = Object.freeze({ '颜': 'fur', '躯体': 'fur',
  ...Object.fromEntries(['衣', '下摆', '下摆+', '兜帽遮', '兜帽遮2'].map(name => [name, 'cloth'])),
});
export const COMPANION_SCREENSHOT_LOOK = Object.freeze({
  id: 'companions-cyrene-v2', sourceLook: CYRENE_SCREENSHOT_LOOK.id,
  characters: Object.freeze(['mini-cyrene', 'mem']),
  hairBrightness: CYRENE_SCREENSHOT_LOOK.hairBrightness,
  skinBrightness: CYRENE_SCREENSHOT_LOOK.skinBrightness,
  policy: 'Adapt Cyrene v2, not a separate game-screenshot calibration: mini shares pink hair, peach skin and neutral fabric; Mem retains source fur hue with texture-only lighting and the hair brightness gain. Eyes, features, metal, jewels, alpha, outlines and emission are excluded.',
});

export function companionScreenshotRole(id, record, renderSource) {
  if (renderSource?.status !== 'ready' || renderSource.sha256 !== COMPANION_RENDER_SOURCES[id]?.sha256) return null;
  const table = id === 'mini-cyrene' ? mini : id === 'mem' ? mem : null;
  if (!table || !Object.hasOwn(table, record?.materialName)) return null;
  const role = table[record.materialName];
  const expected = role === 'hair' ? 'hair' : role === 'face' || (id === 'mem' && record.materialName === '颜') ? 'face' : 'body';
  return record.role === expected ? role : null;
}
export const companionScreenshotRoleValue = role => Object.hasOwn(roles, role) ? roles[role] : 0;
const vec3 = values => `vec3(${values.map(value => value.toFixed(6)).join(', ')})`;

// Reuse the exact adult functions/constants; no changes to the adult shader.
// Companions have no verified game Ramp: never borrow the adult texture atlas.
export const companionScreenshotGLSL = /* glsl */`
  ${cyreneScreenshotGLSL}
  uniform float uScreenshotRole;
  float companionClothWeight(vec3 base) {
    return cyreneClothWeight(base) * (1.0 - referenceSkinWeight(base));
  }
  vec3 companionScreenshotSkin(vec3 base, float band) {
    return min(cyreneBrightenSkin(base * mix(
      ${vec3(CYRENE_SCREENSHOT_LOOK.skinShadow)}, ${vec3(CYRENE_SCREENSHOT_LOOK.skinLight)}, band)), vec3(1.0));
  }
  vec3 companionScreenshotColor(vec3 base, vec3 previous, vec3 faceLight, float band) {
    if (uScreenshotRole == 1.0) return cyreneScreenshotHair(base);
    if (uScreenshotRole == 2.0) return companionScreenshotSkin(base, band);
    if (uScreenshotRole == 3.0) return cyreneScreenshotFace(base * faceLight, base);
    if (uScreenshotRole == 4.0 || uScreenshotRole == 6.0) {
      vec3 fabric = mix(previous, cyreneScreenshotFabric(base, vec3(1.0), band), companionClothWeight(base));
      return uScreenshotRole == 6.0 ? mix(fabric, companionScreenshotSkin(base, band), referenceSkinWeight(base)) : fabric;
    }
    // Mem's face/body are fur, not human skin. Keep its painted pink/white/blue
    // gradients and spots, without hue replacement or new glow on white dots.
    if (uScreenshotRole == 5.0) return min(base * ${CYRENE_SCREENSHOT_LOOK.hairBrightness.toFixed(6)}, vec3(1.0));
    return previous;
  }
`;
