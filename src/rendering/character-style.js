import { LIGHTING_DEFAULTS } from './lighting-controls.js';
import { surfacePolishProfile } from './surface-polish.js';

const preset = (id, name, description, swatches, lighting = null, reference = true, frontlit = false) => Object.freeze({
  id, name, description, swatches: Object.freeze(swatches),
  characters: Object.freeze(['cyrene', 'mini-cyrene', 'mem']),
  features: Object.freeze({ referenceLighting: reference, screenshotReference: reference, ...(frontlit ? { frontlitReference: true } : {}) }),
  lighting: lighting ? Object.freeze({ ...LIGHTING_DEFAULTS, ...lighting }) : null,
});
export const DEFAULT_CHARACTER_STYLE = 'frontlit';
// Keep the native warm/classic recipes. Directional styles use broad bands and
// relative fill <= 1 so the unlit side never overpowers their tinted key light.
export const CHARACTER_STYLE_PRESETS = Object.freeze([
  preset('warm', '暖桃柔光', '柔和粉紫 · 温暖色调', ['#efb0c9', '#f8cfc5', '#baa0d2']),
  preset('daylight', '清透日光', '清亮通透 · 柔和层次', ['#d7edff', '#fff2e3', '#d2cfef'],
    { azimuth: -15, elevation: 45, intensity: 1.08, color: '#f4f8ff', shadowBrightness: 1, softness: 1.8 }),
  preset('sunset', '落日暖光', '温暖偏金 · 傍晚氛围', ['#f5b58d', '#edb1a7', '#987fa9'],
    { azimuth: -65, elevation: 20, intensity: 1.04, color: '#ffe0c2', shadowBrightness: .96, softness: 2 }),
  preset('moonlight', '月色微蓝', '清冷蓝紫 · 宁静夜色', ['#abc9ef', '#b9afdb', '#686f9a'],
    { azimuth: 55, elevation: 35, intensity: .82, color: '#c4d7ff', shadowBrightness: 1, softness: 2.2 }),
  preset('stage', '舞台侧光', '紫调侧光 · 明暗对比', ['#e5b7e5', '#a586c8', '#535075'],
    { azimuth: -80, elevation: 25, intensity: 1.12, color: '#edd6ff', shadowBrightness: .82, softness: 1.8 }),
  preset('frontlit', '秋日向光', '秋日柔光 · 浅粉与珍珠白', ['#fbd2e3', '#fff1e6', '#dad5e5'],
    { azimuth: -12, elevation: 25, intensity: 1, color: '#ffffff', shadowBrightness: 1, softness: 1.8 }, true, true),
  preset('classic', '经典明暗', '原有配方 · 动态明暗', ['#d6a4bf', '#e3cbb9', '#91899f'], null, false),
]);
export const characterStylePreset = id => typeof id === 'string' ? CHARACTER_STYLE_PRESETS.find(p => p.id === id) ?? null : null;
export const characterStylePresets = characterId => CHARACTER_STYLE_PRESETS.filter(p => p.characters.includes(characterId));
export const characterSurfacePolish = (characterId, styleId) => characterId === 'cyrene' && surfacePolishProfile(styleId) ? styleId : 'off';
const featuresOf = state => state.renderFeatures ?? state.characterRender?.features;
const supportsFrontlit = (state, features) => typeof features?.frontlitReference === 'boolean'
  && (state.characterId === 'cyrene' || state.characterRender?.available?.frontlitReference === true);

/** Derive selection from actual renderer state: external API edits must never
 * leave a stale selected card. Existing actor storage owns all persistence. */
export function characterStyleState(state = {}) {
  const features = featuresOf(state), lighting = state.lighting;
  const known = ['cyrene', 'mini-cyrene', 'mem'].includes(state.characterId);
  const supported = known && (state.characterId === 'cyrene'
    ? !state.shaderFallback && typeof features?.screenshotReference === 'boolean'
    : state.characterRender?.status === 'enhanced' && state.characterRender?.available?.screenshotReference === true);
  const match = features && lighting?.settings ? characterStylePresets(state.characterId).find(p => {
    if (features.referenceLighting !== p.features.referenceLighting || (p.features.referenceLighting && features.screenshotReference !== true)) return false;
    if (p.features.frontlitReference && !supportsFrontlit(state, features)) return false;
    if (p.features.referenceLighting && (features.frontlitReference === true) !== (p.features.frontlitReference === true)) return false;
    if (state.characterId === 'cyrene' && !p.features.frontlitReference
      && (state.surfacePolish?.profile ?? 'off') !== characterSurfacePolish(state.characterId, p.id)) return false;
    if (!p.lighting) return lighting.customized === false;
    return lighting.directionOverridden === true && Object.entries(p.lighting).every(([key, value]) => typeof value === 'number'
      ? Math.abs(lighting.settings[key] - value) < 1e-8 : lighting.settings[key]?.toLowerCase() === value);
  }) : null;
  const reason = state.disposed ? '查看器已关闭。' : state.contextLost ? '图形上下文正在恢复，暂时无法切换风格。'
    : state.ready === false || !known || !lighting ? '等待当前角色资源就绪。'
      : !supported || !lighting.available ? '当前材质暂不支持风格预设，已保留原有画面。'
        : !lighting.active ? '当前为原色模式，风格预设暂不可用。' : null;
  return { available: reason === null, id: match?.id ?? null, name: match?.name ?? (lighting ? '自定义' : '等待就绪'),
    description: match?.description ?? '配色或光照已由 API 调整，选择预设可重新统一。', reason,
    defaultId: DEFAULT_CHARACTER_STYLE };
}

/** Apply to the actor before the viewer renders/notifies, so no intermediate
 * frame combines the new palette with the old light. The adult-only surface
 * profile participates in this same transaction. Never touch unrelated switches,
 * camera, expression, pose, blush, environment or resource bytes. */
export function applyCharacterStyle(actor, id) {
  const choice = characterStylePreset(id);
  if (!choice || !actor || actor.isFallback || !choice.characters.includes(actor.id)) return false;
  const before = actor.getViewState?.() ?? actor.getState(), state = { ...before, characterId: actor.id, ready: true };
  if (!characterStyleState(state).available) return false;
  const originalFeatures = featuresOf(before);
  const frontlitSupported = supportsFrontlit(state, originalFeatures);
  if (choice.features.frontlitReference && !frontlitSupported) return false;
  const polish = characterSurfacePolish(actor.id, id), polishSupported = actor.id === 'cyrene' && typeof actor.setSurfacePolish === 'function';
  if (polish !== 'off' && !polishSupported) return false;
  const restorePolish = before.surfacePolish?.profile ?? 'off';
  const nextFeatures = { ...choice.features, ...(frontlitSupported ? { frontlitReference: choice.features.frontlitReference === true } : {}) };
  const restoreFeatures = { referenceLighting: originalFeatures.referenceLighting, screenshotReference: originalFeatures.screenshotReference,
    ...(frontlitSupported ? { frontlitReference: originalFeatures.frontlitReference } : {}) };
  const restoreLight = { ...before.lighting.settings };
  if (!before.lighting.directionOverridden) { delete restoreLight.azimuth; delete restoreLight.elevation; }
  try {
    if (actor.setRenderFeatures(nextFeatures) === false) return false;
    if (polishSupported && actor.setSurfacePolish(polish) === false) throw Error('Surface polish rejected');
    // reset() restores the exact native vectors, not a rounded angle roundtrip.
    if (actor.resetLighting() === false || (choice.lighting && actor.setLighting(choice.lighting) === false)) throw Error('Style lighting rejected');
    return true;
  } catch (error) {
    const restored = actor.setRenderFeatures(restoreFeatures) !== false
      && (!polishSupported || actor.setSurfacePolish(restorePolish) !== false)
      && actor.resetLighting() !== false && actor.setLighting(restoreLight) !== false;
    if (!restored) throw new Error('角色风格切换失败，原设置无法完整恢复。', { cause: error });
    return false;
  }
}
