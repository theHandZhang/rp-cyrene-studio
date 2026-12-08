import { RUNTIME_ASSETS } from '../resources/runtime-assets.js';
// Companion catalog is intentionally separate from the adult Cyrene RP contract.
export const COMPANION_IDS = Object.freeze(['mini-cyrene', 'mem']);
export const COMPANION_CATALOG = Object.freeze({
  'mini-cyrene': Object.freeze({ label: '小昔涟', manifestUrl: RUNTIME_ASSETS.mini, heightRatio: .80, offset: [-.55, 0, .06] }),
  mem: Object.freeze({ label: '迷迷', manifestUrl: RUNTIME_ASSETS.mem, heightRatio: .31, offset: [.47, .31, .08] }),
});

/** Explicit legacy avatar-only links remain avatar-only; the normal entry adds both. */
export function initialCompanions(search = '') {
  const params = new URLSearchParams(search);
  if (!params.has('companions')) return params.has('sceneManifestUrl') && !params.get('sceneManifestUrl') ? [] : [...COMPANION_IDS];
  const value = params.get('companions');
  if (value === 'all') return [...COMPANION_IDS];
  if (COMPANION_IDS.includes(value)) return [value];
  return [];
}

export function validateCompanionManifest(value, id) {
  const fail = (message) => { throw new Error(`伙伴 ${id}: ${message}`); };
  if (!value || value.schemaVersion !== 1 || value.id !== id) fail('清单版本或角色标识不匹配');
  const localFile = (file) => typeof file === 'string' && /^[a-zA-Z0-9_./-]+$/.test(file) && !file.startsWith('/') && file.split('/').every(part => part && part !== '.' && part !== '..');
  if (!localFile(value.model) || !/^[a-f0-9]{64}$/.test(value.modelSha256 ?? '')) fail('缺少本地模型文件或 SHA256');
  if (!Array.isArray(value.expressions) || !value.expressions.length || !value.expressions.some(e => e.id === 'neutral')) fail('缺少默认表情');
  const ids = new Set();
  for (const expression of value.expressions) {
    if (!expression || typeof expression.id !== 'string' || !expression.id || ids.has(expression.id) || typeof expression.label !== 'string' || !expression.weights || typeof expression.weights !== 'object' || Array.isArray(expression.weights)) fail('表情定义无效');
    ids.add(expression.id);
    for (const [name, weight] of Object.entries(expression.weights)) {
      if (!name || !Number.isFinite(weight) || weight < 0 || weight > 1) fail('表情权重必须在 0–1 内');
    }
  }
  if (value.blink !== null && value.blink !== undefined) {
    if (typeof value.blink.morph !== 'string' || !Number.isFinite(value.blink.duration) || value.blink.duration < .08 || value.blink.duration > 1) fail('眨眼定义无效');
    if (value.blink.eyeMorphs !== undefined && (!Array.isArray(value.blink.eyeMorphs) || value.blink.eyeMorphs.some(name => typeof name !== 'string' || !name))) fail('眼部表情遮罩无效');
  }
  if (!Array.isArray(value.actions) || !value.actions.length || !value.actions.some(a => a.id === 'idle' && a.loop === true)) fail('缺少循环待机动作');
  ids.clear();
  for (const action of value.actions) {
    if (!action || typeof action.id !== 'string' || !action.id || ids.has(action.id) || typeof action.label !== 'string' || typeof action.clip !== 'string' || !action.clip || typeof action.loop !== 'boolean') fail('动作定义无效');
    ids.add(action.id);
  }
  if (value.motionLibrary && (!localFile(value.motionLibrary.file) || !/^[a-f0-9]{64}$/.test(value.motionLibrary.sha256 ?? ''))) fail('动作库身份无效');
  return value;
}
